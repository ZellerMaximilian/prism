//! Handwriting: macOS' own text recognition (Vision framework, offline) for pen notes from the iPad.
//! The result lives in the search table `ink` and can be rebuilt at any time; annotations stay as they are.

use objc2::{class, msg_send, rc::{autoreleasepool, Retained}, runtime::AnyObject};
use objc2_foundation::{NSArray, NSData, NSDictionary, NSError, NSString};
use rusqlite::{params, OptionalExtension};
use serde::Serialize;
use tauri::State;

use crate::{err, AppState, R};

#[link(name = "Vision", kind = "framework")]
extern "C" {}

/// Results Vision itself hardly believes in are noise (drawings, arrows).
const MIN_CONFIDENCE: f32 = 0.3;

/// Text in a picture (PNG), line by line from top to bottom.
fn recognize(png: &[u8]) -> R<String> {
    autoreleasepool(|_| {
        let data = NSData::with_bytes(png);
        let options = NSDictionary::<NSString, AnyObject>::new();
        let languages = NSArray::from_retained_slice(&[NSString::from_str("de-DE"), NSString::from_str("en-US")]);
        // SAFETY: plain calls of documented Vision methods, with the argument and return types of their headers.
        unsafe {
            let handler: *mut AnyObject = msg_send![class!(VNImageRequestHandler), alloc];
            let handler: *mut AnyObject = msg_send![handler, initWithData: &*data, options: &*options];
            let handler = Retained::from_raw(handler).ok_or("Bild nicht lesbar")?;
            let request: *mut AnyObject = msg_send![class!(VNRecognizeTextRequest), new];
            let request = Retained::from_raw(request).ok_or("Texterkennung nicht verfügbar")?;
            let _: () = msg_send![&*request, setRecognitionLevel: 0isize]; // accurate
            let _: () = msg_send![&*request, setUsesLanguageCorrection: true];
            let _: () = msg_send![&*request, setRecognitionLanguages: &*languages];
            let requests: Retained<NSArray<AnyObject>> = NSArray::from_retained_slice(&[request.clone()]);
            let mut error: *mut NSError = std::ptr::null_mut();
            let ok: bool = msg_send![&*handler, performRequests: &*requests, error: &mut error];
            if !ok {
                return Err(error.as_ref().map(|e| e.localizedDescription().to_string()).unwrap_or("Texterkennung fehlgeschlagen".into()));
            }
            let results: Option<Retained<NSArray<AnyObject>>> = msg_send![&*request, results];
            let mut lines = Vec::new();
            for line in results.iter().flat_map(|r| r.iter()) {
                let best: Retained<NSArray<AnyObject>> = msg_send![&*line, topCandidates: 1usize];
                let Some(best) = best.firstObject() else { continue };
                let confidence: f32 = msg_send![&*best, confidence];
                if confidence >= MIN_CONFIDENCE {
                    let text: Retained<NSString> = msg_send![&*best, string];
                    lines.push(text.to_string());
                }
            }
            Ok(lines.join("\n"))
        }
    })
}

#[derive(Serialize)]
pub struct Ink {
    id: String,
    /// what the drawing looked like when it was read, see pdf/ink.ts
    sig: String,
    text: String,
}

/// What is known about the pen notes of a PDF. Forgets entries of deleted annotations.
#[tauri::command]
pub fn ink_list(state: State<AppState>, pdf: String) -> R<Vec<Ink>> {
    state.with(|v| {
        v.db.execute("DELETE FROM ink WHERE id NOT IN (SELECT id FROM annotations)", []).map_err(err)?;
        let mut stmt = v
            .db
            .prepare("SELECT i.id, i.sig, i.body FROM ink i JOIN annotations a ON a.id = i.id WHERE a.pdf = ?1")
            .map_err(err)?;
        let rows = stmt
            .query_map(params![pdf], |r| Ok(Ink { id: r.get(0)?, sig: r.get(1)?, text: r.get(2)? }))
            .map_err(err)?;
        Ok(rows.flatten().collect())
    })
}

/// Read the handwriting in a picture of the annotation and remember it for the search.
#[tauri::command(async)]
pub fn ink_read(state: State<AppState>, id: String, sig: String, png: Vec<u8>) -> R<String> {
    let text = recognize(&png)?;
    state.with(|v| {
        let known: Option<String> =
            v.db.query_row("SELECT id FROM annotations WHERE id = ?1", params![id], |r| r.get(0)).optional().map_err(err)?;
        v.db.execute("DELETE FROM ink WHERE id = ?1", params![id]).map_err(err)?;
        if known.is_some() {
            v.db.execute("INSERT INTO ink(id, sig, body) VALUES(?1, ?2, ?3)", params![id, sig, text]).map_err(err)?;
        }
        Ok(text)
    })
}

#[cfg(test)]
mod tests {
    /// PRISM_OCR=/path/to.png cargo test reads_picture -- --nocapture
    #[test]
    fn reads_picture() {
        if let Ok(p) = std::env::var("PRISM_OCR") {
            println!("{}", super::recognize(&std::fs::read(p).unwrap()).unwrap());
        }
        assert!(super::recognize(b"kein Bild").is_err());
    }
}
