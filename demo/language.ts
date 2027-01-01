/** The demo starts in English, whatever the browser speaks. Has to run before i18n.ts reads the choice. */
try {
  if (!localStorage.getItem("prism.lang")) localStorage.setItem("prism.lang", "en");
} catch {}
