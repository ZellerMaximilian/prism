# Prism Python kernel: runs code cells from notes and streams results back as JSON lines.
# Every note gets its own namespace, so variables persist between the cells of one note.
import math
import ast, base64, io, json, os, signal, sys, threading, time, traceback

OUT = sys.__stdout__
_lock = threading.Lock()


def send(msg):
    with _lock:
        OUT.write(json.dumps(msg, ensure_ascii=False) + "\n")
        OUT.flush()


class Stream(io.TextIOBase):
    """Sends print() output of the running cell straight to Prism."""

    def __init__(self, name):
        self.name = name
        self.cur = None

    def write(self, s):
        if s and self.cur is not None:
            send({"id": self.cur, "type": "stream", "name": self.name, "text": s})
        return len(s)

    def flush(self):
        pass


stdout, stderr = Stream("stdout"), Stream("stderr")
sys.stdout, sys.stderr = stdout, stderr

os.environ.setdefault("MPLBACKEND", "Agg")
spaces = {}
state = {"id": None, "overrides": {}, "widgets": []}


# ---------------------------------------------------------------- rich output

def _plt():
    m = sys.modules.get("matplotlib.pyplot")
    return m


def figure_png(fig):
    buf = io.BytesIO()
    fig.savefig(buf, format="png", dpi=144, bbox_inches="tight")
    return base64.b64encode(buf.getvalue()).decode()


def rich(obj):
    """Best representation of a value: image, LaTeX, HTML or text."""
    plt = _plt()
    if plt is not None:
        try:
            from matplotlib.figure import Figure
            from matplotlib.axes import Axes

            if isinstance(obj, Axes):
                obj = obj.figure
            if isinstance(obj, Figure):
                data = figure_png(obj)
                plt.close(obj)
                return {"type": "image", "png": data}
        except Exception:
            pass
    for attr, kind in (("_repr_latex_", "latex"), ("_repr_html_", "html"), ("_repr_markdown_", "markdown")):
        f = getattr(obj, attr, None)
        if callable(f) and not isinstance(obj, type):
            try:
                v = f()
            except Exception:
                v = None
            if v:
                if kind == "latex":
                    # sympy gives $\displaystyle ...$
                    v = v.strip()
                    v = v.strip("$").replace("\\displaystyle", "").strip()
                return {"type": kind, "data": v, "text": _repr(obj)}
    png = getattr(obj, "_repr_png_", None)
    if callable(png):
        try:
            v = png()
            if v:
                return {"type": "image", "png": base64.b64encode(v).decode()}
        except Exception:
            pass
    return {"type": "text", "data": _repr(obj)}


def _repr(obj):
    try:
        r = repr(obj)
    except Exception as e:
        r = f"<repr fehlgeschlagen: {e}>"
    return r if len(r) < 20000 else r[:20000] + " …"


def display(*objs):
    for o in objs:
        r = rich(o)
        r["kind"] = r.pop("type")
        send({"id": state["id"], "type": "display", **r})


def flush_figures():
    plt = _plt()
    if plt is None:
        return
    for num in plt.get_fignums():
        fig = plt.figure(num)
        if fig.axes:
            send({"id": state["id"], "type": "display", "kind": "image", "png": figure_png(fig)})
        plt.close(fig)


# ---------------------------------------------------------------- widgets

def _widget(kind, name, default, **spec):
    if not isinstance(name, str):
        raise TypeError("Der erste Parameter ist der Name des Reglers, z.B. slider(\"a\", 0, 10)")
    value = state["overrides"].get(name, default)
    if not any(w["name"] == name for w in state["widgets"]):
        state["widgets"].append({"kind": kind, "name": name, "value": value, **spec})
    return value


def _plain(x):
    """int stays int, everything else (numpy, Fraction, "0.5") becomes float."""
    if isinstance(x, int):
        return int(x)
    i = getattr(x, "__index__", None)
    return i() if i else float(x)


def _whole(x):
    return int(x) if float(x).is_integer() else x


def _nice_step(span):
    """About 100 steps, rounded to 1, 2 or 5 times a power of ten."""
    raw = abs(span) / 100 or 0.01
    p = 10.0 ** math.floor(math.log10(raw))
    return float("%.10g" % (p * next(f for f in (1, 2, 5, 10) if f * p >= raw * 0.999)))


def slider(name, min=0, max=10, step=None, value=None):
    """Schieberegler: gibt den eingestellten Wert zurück; Verschieben führt die Zelle neu aus.

    slider("n", 1, 10)          ganze Zahlen; eine eingetippte Kommazahl gilt trotzdem
    slider("n", 1, 10, step=1)  immer ganze Zahlen (z.B. für range)
    slider("a", 0.0, 5)         Kommazahlen, Schrittweite automatisch
    slider("a", 0, 5, step=0.1) Kommazahlen mit fester Schrittweite
    """
    lo, hi = _plain(min), _plain(max)
    given = None if step is None else _plain(step)
    start = lo if value is None else _plain(value)
    if lo > hi:
        lo, hi = hi, lo
    if given is not None and given <= 0:
        raise ValueError("step muss größer als 0 sein")
    decimal = any(isinstance(x, float) for x in (lo, hi, given, start))
    grid = given if given is not None else _nice_step(hi - lo) if decimal else 1
    v = state["overrides"].get(name, start)
    try:
        v = _plain(v)
    except Exception:
        v = start
    v = lo if v < lo else hi if v > hi else v
    if decimal:
        v = float("%.12g" % v)
    elif given is not None:
        v = int(round(v))
    else:
        v = _whole(v)
    if not any(w["name"] == name for w in state["widgets"]):
        state["widgets"].append({"kind": "slider", "name": name, "value": v, "min": lo, "max": hi, "step": grid, "default": start,
                                 "whole": not decimal and given is not None})
    return v


def dropdown(name, options, value=None):
    options = list(options)
    v = _widget("dropdown", name, options[0] if value is None else value, options=[str(o) for o in options])
    for o in options:
        if str(o) == str(v):
            return o
    return v


def checkbox(name, value=False):
    v = _widget("checkbox", name, bool(value))
    return v in (True, "true", "True", 1)


def number(name, value=0):
    v = _widget("number", name, value)
    try:
        v = _plain(v)
        return float(v) if isinstance(value, float) else _whole(v)
    except Exception:
        return value


# ---------------------------------------------------------------- execution

def namespace(note):
    ns = spaces.get(note)
    if ns is None:
        ns = {"__name__": "__main__", "__builtins__": __builtins__, "display": display,
              "slider": slider, "dropdown": dropdown, "checkbox": checkbox, "number": number}
        spaces[note] = ns
    return ns


def run(req):
    cid = req["id"]
    state.update(id=cid, overrides=req.get("overrides") or {}, widgets=[])
    stdout.cur = stderr.cur = cid
    ns = namespace(req.get("note", ""))
    cwd = req.get("cwd")
    if cwd and os.path.isdir(cwd):
        os.chdir(cwd)
        if cwd not in sys.path:
            sys.path.insert(0, cwd)
    ok = True
    send({"id": cid, "type": "start"})
    t0 = time.perf_counter()
    try:
        tree = ast.parse(req["code"], filename="<zelle>", mode="exec")
        last = None
        if tree.body and isinstance(tree.body[-1], ast.Expr):
            last = ast.Expression(tree.body.pop().value)
        exec(compile(tree, "<zelle>", "exec"), ns)
        if last is not None:
            v = eval(compile(last, "<zelle>", "eval"), ns)
            if v is not None:
                plt = _plt()
                # plt.plot(...) returns lists of artists; the figure itself is shown anyway.
                if not (plt is not None and _is_artist_noise(v)):
                    ns["_"] = v
                    display(v)
        flush_figures()
    except KeyboardInterrupt:
        ok = False
        send({"id": cid, "type": "error", "ename": "Abgebrochen", "evalue": "", "tb": ""})
    except BaseException as e:
        ok = False
        tb = traceback.extract_tb(e.__traceback__)
        tb = [f for f in tb if f.filename == "<zelle>" or "site-packages" not in f.filename and f.filename != __file__]
        lines = traceback.format_list(tb[-4:]) if tb else []
        if isinstance(e, SyntaxError):
            lines = traceback.format_exception_only(type(e), e)[:-1]
        send({"id": cid, "type": "error", "ename": type(e).__name__, "evalue": str(e), "tb": "".join(lines)})
        try:
            flush_figures()
        except Exception:
            pass
    finally:
        stdout.cur = stderr.cur = None
    send({"id": cid, "type": "done", "ok": ok, "widgets": state["widgets"], "ms": round((time.perf_counter() - t0) * 1000)})


def _is_artist_noise(v):
    try:
        from matplotlib.artist import Artist
        from matplotlib.axes import Axes
        from matplotlib.figure import Figure

        if isinstance(v, (Axes, Figure)):
            return False
        if isinstance(v, Artist):
            return True
        if isinstance(v, (list, tuple)) and v and all(isinstance(x, Artist) for x in v):
            return True
        if type(v).__name__ in ("BarContainer", "ErrorbarContainer", "StemContainer"):
            return True
        if isinstance(v, tuple) and len(v) == 3 and type(v[2]).__name__ in ("BarContainer", "list"):
            return True  # plt.hist
    except Exception:
        pass
    return False


def main():
    signal.signal(signal.SIGINT, signal.default_int_handler)
    send({"type": "ready", "version": sys.version.split()[0], "exe": sys.executable})
    while True:
        try:
            line = sys.stdin.readline()
        except KeyboardInterrupt:
            continue
        if not line:
            break
        line = line.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
        except Exception:
            continue
        op = req.get("op")
        try:
            if op == "run":
                run(req)
        except KeyboardInterrupt:
            send({"id": req.get("id"), "type": "done", "ok": False, "widgets": []})


if __name__ == "__main__":
    main()
