/* @jsx React.createElement */
const { useState: useStateEE, useEffect: useEffectEE, useRef: useRefEE, useMemo: useMemoEE } = React;

/* Il guard "non svuotare" (PGE #209) e il catalogo degli envelope vivono in
   src/lib/ dalla #140: sono le due funzioni pure di questo file il cui errore
   nessun altro controllo intercetta, e da li' i test node le eseguono davvero
   invece di estrarle dal sorgente. Qui resta la colla React — stato, canvas,
   eventi — come app.jsx fa con PGEHistoryCore.
     wouldEmptyEnv  → window.PGEEnv        (envelope-loops.js)
     listEnvelopes  → window.PGEEnvCatalog (envelope-catalog.js)
   La terza e' remapEnvY, la proporzione del copia/incolla fra parametri: da
   quando density non ha tetto (#170) uno dei due domini puo' essere aperto, e
   li' la proporzione scriveva NaN.
     remapEnvY      → window.PGEEnvUtils   (envelope-utils.js) */
const wouldEmptyEnv = window.PGEEnv.wouldEmptyEnv;
const listEnvelopes = window.PGEEnvCatalog.listEnvelopes;
const remapEnvY = window.PGEEnvUtils.remapEnvY;

function getNested(obj, path) {return path.reduce((o, k) => o == null ? o : o[k], obj);}
function patchForPath(stream, path, value) {
  // A qualunque profondita': gli envelope delle mappe (PGE #310) stanno a
  // quattro livelli — `_extra.maps.<nome>.r` — e la versione a tre ne
  // scriveva il terzo, cioe' sostituiva la mappa intera con l'envelope.
  const set = (obj, i) => ({ ...(obj || {}),
    [path[i]]: i === path.length - 1 ? value : set((obj || {})[path[i]], i + 1) });
  if (path.length === 1) return { [path[0]]: value };
  return { [path[0]]: set(stream[path[0]], 1) };
}

// `fine` è la dichiarazione di precisione della voce di catalogo, non il suo
// suffisso: le curve del loop restano a grana fine anche in normalized, dove
// unit è la stringa vuota (issue #126). Legare i decimali all'unità le avrebbe
// portate da 0.250 a 0.25 proprio dove servono più decimali, non meno.
function fmtY(v, env) {
  if (env.fine) return v.toFixed(3);
  if (env.unit === "%") return Math.round(v).toString();
  if (env.unit === "°") return Math.round(v).toString();
  if (Math.abs(v) >= 100) return v.toFixed(0);
  if (Math.abs(v) >= 10) return v.toFixed(1);
  return v.toFixed(2);
}

/* ---------- EnvParamSelect ---------- */
function EnvParamSelect({ envelopes, value, onChange, compact }) {
  const { Icon } = window.PGE;
  const [open, setOpen] = useStateEE(false);
  const [menuPos, setMenuPos] = useStateEE({ top: 0, left: 0, width: 0 });
  const ref = useRefEE(null);
  const btnRef = useRefEE(null);
  useEffectEE(() => {
    if (open && btnRef.current) {
      const r = btnRef.current.getBoundingClientRect();
      const MARGIN = 6;
      const spaceBelow = window.innerHeight - r.bottom - MARGIN;
      const spaceAbove = r.top - MARGIN;
      const flipUp = spaceBelow < 120 && spaceAbove > spaceBelow;
      setMenuPos({
        top: r.bottom + 2,
        bottom: window.innerHeight - r.top + 2,
        left: r.left,
        width: r.width,
        flipUp,
        maxH: Math.min(320, flipUp ? spaceAbove : spaceBelow),
      });
    }
  }, [open]);
  useEffectEE(() => {
    function onDoc(e) {if (ref.current && !ref.current.contains(e.target)) setOpen(false);}
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);
  useEffectEE(() => {
    function onResize() { setOpen(false); }
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  const cur = envelopes.find((e) => e.key === value) || envelopes[0];
  const groups = {};
  envelopes.forEach((e) => {(groups[e.group] = groups[e.group] || []).push(e);});
  return (
    <div className={"ee-psel-wrap" + (compact ? " compact" : "")} ref={ref}>
      <button className="ee-psel-btn" ref={btnRef} onClick={() => setOpen((o) => !o)}>
        {compact ? null : <span className="ee-psel-grp">{cur.group}</span>}
        {compact ? null : <span className="ee-psel-sep">/</span>}
        <span className="ee-psel-lbl" title={cur.inert}>{cur.label}
          {cur.inert ? <span className="ee-psel-inert"> · inerte</span> : null}</span>
        <Icon name="chevronDown" size={11} />
      </button>
      {open ?
      <div className="ee-psel-menu"
        style={{
          position: "fixed",
          ...(menuPos.flipUp ? { bottom: menuPos.bottom } : { top: menuPos.top }),
          left: menuPos.left,
          minWidth: compact ? menuPos.width : 240,
          maxHeight: menuPos.maxH || 320,
        }}>
          {Object.entries(groups).map(([g, items]) =>
        <div key={g} className="ee-psel-group">
              <div className="ee-psel-group-lbl">{g}</div>
              {items.map((it) =>
          <button key={it.key}
          className={"ee-psel-item" + (it.key === cur.key ? " on" : "")}
          onClick={() => {onChange(it.key);setOpen(false);}} title={it.inert}>
                  <span className="ee-psel-item-l">{it.label}
                    {it.inert ? <span className="ee-psel-inert"> · inerte</span> : null}</span>
                  <span className="ee-psel-item-u">{it.unit || "·"}</span>
                </button>
          )}
            </div>
        )}
        </div> :
      null}
    </div>);

}

/* ---------- la forma dell'envelope, come la giudica il motore ----------
   La regola e' PGEEnv.envShapeError (envelope-loops.js), lo specchio dei guard
   di EnvelopeBuilder (PGE #211, #180); qui c'e' solo la frase. I corpi che la
   accendono non li scrive nessun gesto di questo editor — i drag del pattern
   restano fra i vicini e in [0, 100] — ma il tab Raw si', ed e' qui che
   l'autore li guarda disegnati: a volte non disegnati affatto (un `n_reps:
   true` non e' un blocco che l'anteprima sappia espandere), a volte disegnati
   oltre il ciclo (una x a 150). Il tab Raw dice lo stesso errore con parole
   sue, sulla riga della chiave. */
function shapeErrorHint(e) {
  const v = typeof e.value === "number" ? String(e.value) : JSON.stringify(e.value);
  switch (e.where) {
    case "points":
      return e.why === "empty"
        ? "l'envelope non ha punti: un corpo vuoto non e' un envelope"
        : `\`points\` dev'essere una lista di breakpoint — trovato ${JSON.stringify(e.value.points)}`;
    case "type":
      return `il type ${v} dell'envelope non e' fra ${window.PGEEnv.INTERP_TYPES.join(", ")}`;
    case "compact.interp":
      return `l'interp ${v} (quarto elemento del blocco compatto, il tipo dell'envelope) non e' fra ${window.PGEEnv.INTERP_TYPES.join(", ")}`;
    case "point":
      return `l'elemento ${e.index} non e' un breakpoint [t, v] / [t, v, type], un BP group ne' un blocco compatto: ${v}`;
    case "group.interp":
      return `l'interp del BP group ${v} non e' fra ${window.PGEEnv.INTERP_TYPES.join(", ")}`;
    case "group.points":
      return "un BP group richiede almeno 2 punti (un punto isolato si scrive come breakpoint nudo)";
    case "compact.n_reps":
      if (e.why === "reps-max") return `n_reps (terzo elemento del blocco compatto) puo' essere al massimo ${window.PGEEnv.COMPACT_REPS_MAX} — trovato ${v}: controlla che non ci sia uno zero di troppo`;
      return `n_reps (terzo elemento del blocco compatto) dev'essere un intero ≥ 1 — trovato ${v}${typeof e.value === "boolean" ? " (true non e' 1)" : ""}`;
    case "compact.end_time":
      return e.why === "offset"
        ? `end_time ${v} deve superare l'inizio del blocco (${+e.start.toFixed(6)}): e' un istante assoluto, non una durata`
        : `end_time (secondo elemento del blocco compatto) dev'essere un numero finito — trovato ${v}`;
    case "compact.pattern":
      if (e.why === "empty") return "il pattern del blocco compatto e' vuoto";
      if (e.why === "range") return `punto ${e.point} del pattern: x = ${v} e' fuori da [0, 100] (percentuale del ciclo)`;
      if (e.why === "order") return `punto ${e.point} del pattern: x = ${v} torna indietro — una x ripetuta va bene, una minore no`;
      return `il punto ${e.point} del pattern dev'essere [x%, y] o [x%, y, type] con numeri (true non e' 1) — trovato ${v}`;
    case "compact.time_dist":
      return `time_dist ${v}: la distribuzione non si costruisce`;
    default:
      return `envelope malformato: ${v}`;
  }
}

/* ---------- LoopBlockPanel — controls for the selected loop ---------- */
const DIST_TYPES = [
{ val: "linear", label: "linear", hint: "durate uguali" },
{ val: "exponential", label: "exp", hint: "accelerando · cicli sempre più brevi" },
{ val: "logarithmic", label: "log", hint: "ritardando · cicli sempre più lunghi" },
{ val: "geometric", label: "geo", hint: "progressione geometrica · ratio>1 ritarda" },
{ val: "power", label: "power", hint: "power law · cresce come (i+1)^e" }];

const _INTERP_TYPES = [
{ val: "linear", label: "linear" },
{ val: "cubic", label: "cubic" },
{ val: "step", label: "step" }];

const DIST_PARAM = {
  linear: [],
  exponential: [{ key: "rate", label: "rate", def: 2.0, min: 0.1, max: 10, step: 0.1 }],
  logarithmic: [{ key: "base", label: "base", def: 2.0, min: 1.1, max: 10, step: 0.1 }],
  geometric: [{ key: "ratio", label: "ratio", def: 1.5, min: 0.1, max: 5, step: 0.05 }],
  power: [{ key: "exponent", label: "exponent", def: 2.0, min: 0.1, max: 6, step: 0.1 }]
};
function distType(d) {return typeof d === "string" ? d : d && d.type || "linear";}
function distParams(d) {return typeof d === "object" && d ? d : {};}

/* `interp` e' l'interp EFFETTIVO dei segmenti interni del blocco (PGEEnv
   .blockInterp: i tag del pattern, o il globale), non lo slot 3: per il motore
   lo slot 3 e' il tipo globale dell'envelope o niente (#191). Sceglierlo passa
   da `onSetInterp`, che lo scrive sui punti del pattern (PGEEnv.setBlockInterp).
   `slotNote` dice, quando serve, che cosa fa lo slot 3 scritto nel blocco. */
function LoopBlockPanel({ block, interp, slotNote, onUpdate, onSetInterp, onDelete, onDeleteBlocked, color, interpTypes }) {
  // interpTypes: ristretto a ["step"] sui domini discreti (read_direction),
  // dove gli altri valori sono errori di parse e non curve alternative.
  const INTERP_TYPES = interpTypes || _INTERP_TYPES;
  const { Icon } = window.PGE;
  if (!block) return null;
  const [, end, n, , dist] = block.raw;
  const dtype = distType(dist);
  const dparams = distParams(dist);

  /* Ogni setter cambia il SUO slot e lascia gli altri come sono. Prima
     ricostruivano il blocco a cinque slot con `interp || "linear"` e
     `dist || "linear"`: perdevano `wrap` (slot 5) e dichiaravano uno slot 3
     che per il motore e' il tipo globale — in una lista, cambiare n_reps al
     primo blocco poteva cambiare l'interp di tutto l'envelope. Uno slot
     saltato davanti a quello che si scrive resta null, che il motore legge
     come non dichiarato. */
  function put(i, v) {
    const nb = block.raw.slice();
    while (nb.length < i) nb.push(null);
    nb[i] = v;
    onUpdate(nb);
  }
  function setN(v) {
    put(2, Math.max(1, Math.min(window.PGEEnv.COMPACT_REPS_MAX, Math.round(v))));
  }
  function setDistType(v) {
    if (v === "linear") put(4, "linear");else
    {
      const params = (DIST_PARAM[v] || []).reduce((a, p) => (a[p.key] = p.def, a), {});
      put(4, { type: v, ...params });
    }
  }
  function setDistParam(key, value) {
    put(4, { type: dtype, ...dparams, [key]: value });
  }
  function setEnd(v) {
    const ne = Math.max(block.start + 0.001, Math.min(1, v));
    put(1, +ne.toFixed(4));
  }

  const params = DIST_PARAM[dtype] || [];

  return (
    <div className="ee-loop-panel" style={{ borderColor: color }}>
      <div className="ee-loop-panel-head">
        <span className="ee-loop-panel-icon" style={{ color }}>↻</span>
        <span className="ee-loop-panel-title">loop block</span>
        <span className="ee-loop-panel-meta mono">
          [{block.start.toFixed(3)} → {block.end.toFixed(3)}] · {block.pattern.length}pt × {n} cycles
        </span>
        <span style={{ flex: 1 }} />
        {/* Disabilitato quando questo blocco e' tutto l'envelope: toglierlo
            scriverebbe `[]`, che il motore rifiuta (PGE #209). Un bottone
            inerte e spiegato e' meglio di un click che non fa niente. */}
        <button className="ee-loop-panel-del" disabled={!!onDeleteBlocked}
                title={onDeleteBlocked ? "e' l'unico contenuto dell'envelope: aggiungi un breakpoint o un altro loop prima di rimuoverlo" : "remove loop"}
                onClick={onDelete}>
          <Icon name="trash" size={11} />
        </button>
      </div>

      <div className="ee-loop-panel-row">
        <label className="ee-loop-fld">
          <span className="ee-loop-lbl">n_reps</span>
          <div className="ee-loop-stepper">
            <button onClick={() => setN(n - 1)} disabled={n <= 1}>−</button>
            <span className="mono">{n}</span>
            <button onClick={() => setN(n + 1)} disabled={n >= window.PGEEnv.COMPACT_REPS_MAX}>+</button>
          </div>
        </label>

        <label className="ee-loop-fld">
          <span className="ee-loop-lbl">end_time</span>
          <input type="number" className="ee-loop-input mono"
          value={end} min={0} max={1} step={0.01}
          onChange={(e) => setEnd(parseFloat(e.target.value) || 0)} />
          <span className="ee-loop-unit mono">x</span>
        </label>

        <label className="ee-loop-fld">
          <span className="ee-loop-lbl">interp</span>
          <select className="ee-loop-select mono" value={interp}
          onChange={(e) => onSetInterp(e.target.value)}>
            {interp === "mixed" ? <option value="mixed" disabled>mixed</option> : null}
            {INTERP_TYPES.map((o) => <option key={o.val} value={o.val}>{o.label}</option>)}
          </select>
        </label>

        <label className="ee-loop-fld">
          <span className="ee-loop-lbl">time_dist</span>
          <select className="ee-loop-select mono" value={dtype}
          onChange={(e) => setDistType(e.target.value)}>
            {DIST_TYPES.map((o) => <option key={o.val} value={o.val}>{o.label}</option>)}
          </select>
        </label>

        {params.map((p) =>
        <label key={p.key} className="ee-loop-fld">
            <span className="ee-loop-lbl">{p.label}</span>
            <input type="number" className="ee-loop-input mono"
          value={dparams[p.key] != null ? dparams[p.key] : p.def}
          min={p.min} max={p.max} step={p.step}
          onChange={(e) => setDistParam(p.key, parseFloat(e.target.value) || p.def)} />
          </label>
        )}
      </div>

      {/* La distribuzione temporale dichiarata non è costruibile: il motore
          rifiuta questo blocco (PGE #208) mentre l'anteprima qui sopra è
          disegnata con il ripiego lineare. Senza questa riga il disegno
          sarebbe indistinguibile da un `linear` scritto davvero, e l'errore
          si scoprirebbe solo a render fallito. */}
      {block.distError ? (
        <div className="ee-loop-panel-hint mono" style={{ color: "var(--status-error)" }}>
          {block.distError.kind === "name"
            ? `time_dist "${block.distError.name}" non esiste: il motore rifiuta il blocco. Validi: ${window.PGEEnv.TIME_DIST_NAMES.join(", ")}.`
            : block.distError.kind === "overflow"
            /* Né il parametro né n_reps è fuori posto da solo: è la coppia a
               esplodere, quindi il messaggio nomina entrambi e lascia scegliere
               quale ridurre — come fa l'hint del motore (PGE #212).

               Le due frasi del motore arrivano da `window.PGEEnv`, non da qui:
               sono testo suo, e la parità le chiede all'hint vero (PGE #293).
               Diceva «non sta in un float», che era l'hint di allora, e quando
               il motore ha smesso di dirlo — la guardia sulla somma prende
               anche le somme `nan`, e un `nan` in un float ci sta — questa
               riga è rimasta indietro senza che niente parlasse: l'avviso
               nell'editor e l'errore del render non si riconoscevano più.

               Qui serve la sola diagnosi della coppia, e non quella dell'altro
               ramo del motore (un parametro non finito, dove ridurre i cicli
               non aiuta): `timeDistError` dà `kind: "overflow"` solo per
               parametri finiti — un `.nan`/`.inf` esce prima come
               `kind: "param"` — quindi quel ramo non è raggiungibile da questa
               stringa. */
            ? `time_dist ${block.distError.name}: con ${block.distError.param}=${block.distError.value} e n_reps=${block.distError.nReps} ${window.PGEEnv.TIME_DIST_OVERFLOW_WHY}, quindi il motore rifiuta il blocco. Riduci n_reps, oppure ${window.PGEEnv.TIME_DIST_OVERFLOW_FIX[block.distError.param] || `riduci ${block.distError.param}`}.`
            : `time_dist ${block.distError.name}: il parametro "${block.distError.param}" non è valido e il motore rifiuta il blocco.`}
          {" "}L'anteprima qui sopra usa cicli di durata uguale.
        </div>
      ) : null}

      {/* Il ripiego opposto a quello di distError, e per questo con parole
          opposte: la' il messaggio puo' dire che il motore rifiuta il blocco,
          perche' `timeDistError` ha appena stabilito che lo rifiuta. Qui no —
          la guardia scatta quando il conto in doppia precisione dell'anteprima
          non arriva, e questo non dice niente su cosa fara' il motore: dentro
          la banda in cui `timeDistError` tace — {geometric, ratio: 2}, dove
          viene dalla lettura intera, e {exponential, rate: 0.5}, dove viene dal
          pareggio sul limite dei float; entrambe a 1024 cicli — il motore
          rifiuta comunque. Il testo si limita
          quindi a quello che si sa: i numeri disegnati non sono le durate del
          blocco. Resta warn e non error, e senza inviti a cambiare il valore,
          perche' nello YAML puo' non esserci niente da correggere. */}
      {!block.distError && block.previewFallback ? (
        <div className="ee-loop-panel-hint mono" style={{ color: "var(--status-warn)" }}>
          l'anteprima non arriva al conto di questa distribuzione — i valori escono dal
          range dei float — e ripiega su cicli di durata uguale: le durate qui sopra non
          sono quelle del blocco.
        </div>
      ) : null}
      {slotNote ? <div className="ee-loop-panel-hint mono">{slotNote}</div> : null}
      <div className="ee-loop-panel-hint mono">
        pattern · {block.pattern.length} pt · x∈[0,100]% di ciclo · drag i punti del 1° ciclo per modificare il pattern · drag l'edge destro del loop per allungarlo
      </div>
    </div>);

}

/* ---------- BPZonePanel — controls for the selected BP macro-zone ----------
   Simmetrico a LoopBlockPanel: una macrozona di breakpoint (run di BP
   consecutivi) ha il proprio selettore interp (BP group [points, interp],
   PGE #64). L'interp governa i soli segmenti interni della zona; il segmento
   in uscita dall'ultimo punto segue il default globale. */
function BPZonePanel({ zone, interp, color, onSetInterp, interpTypes }) {
  const INTERP_TYPES = interpTypes || _INTERP_TYPES;
  if (!zone) return null;
  const n = zone.indices.length;
  return (
    <div className="ee-loop-panel" style={{ borderColor: color }}>
      <div className="ee-loop-panel-head">
        <span className="ee-loop-panel-icon" style={{ color }}>▱</span>
        <span className="ee-loop-panel-title">bp zone</span>
        <span className="ee-loop-panel-meta mono">
          [{zone.start.toFixed(3)} → {zone.end.toFixed(3)}] · {n} bp
        </span>
        <span style={{ flex: 1 }} />
      </div>
      <div className="ee-loop-panel-row">
        <label className="ee-loop-fld">
          <span className="ee-loop-lbl">interp</span>
          <select className="ee-loop-select mono" value={interp}
          onChange={(e) => onSetInterp(e.target.value)}>
            {interp === "mixed" ? <option value="mixed" disabled>mixed</option> : null}
            {INTERP_TYPES.map((o) => <option key={o.val} value={o.val}>{o.label}</option>)}
          </select>
        </label>
      </div>
      <div className="ee-loop-panel-hint mono">
        interp di zona · governa i segmenti interni ({n} pt → {Math.max(0, n - 1)} seg) · il segmento in uscita segue il default globale · shift+click su un segmento ▸ override per-punto
      </div>
    </div>);

}

let _envClipboard = null;

function EnvelopeEditor({ stream, pxPerSec, duration, playhead, onChange, onLoopPanelChange, focusKey, arrowOwnerRef, samples }) {
  const { Icon, NumberField } = window.PGE;
  // Chosen sample's duration drives the loop-window clamps (loop_* can't reach
  // past the sample's end). Same lookup the Inspector uses; undefined when the
  // sample isn't found or durations aren't available (file:// / server down).
  const sampleDur = (stream && samples)
    ? (samples.find((s) => s.name === stream.sample) || {}).duration
    : undefined;
  const envelopes = useMemoEE(() => listEnvelopes(stream, sampleDur), [stream, sampleDur]);
  const [selectedKey, setSelectedKey] = useStateEE(null);
  const [dragging, setDragging] = useStateEE(null);
  const [hoverBP, setHoverBP] = useStateEE(null);
  const [hoverBlock, setHoverBlock] = useStateEE(null);
  const [selectedBlock, setSelectedBlock] = useStateEE(null); // originalIdx of selected loop
  const [selectedZone, setSelectedZone] = useStateEE(null); // index into macroZones of selected bps zone
  const [selectedBP, setSelectedBP] = useStateEE(null); // originalIdx of selected breakpoint
  const [selectedPattern, setSelectedPattern] = useStateEE(null); // {blockIdx, patIdx} of selected pattern point inside a loop
  const [ctxMenu, setCtxMenu] = useStateEE(null); // { bpOrigIdx, x, y, curInterp } | null
  const [shiftHeld, setShiftHeld] = useStateEE(false);
  const [hoverSeg, setHoverSeg] = useStateEE(null); // index into segHitPaths
  const bodyRef = useRefEE(null);
  const svgRef = useRefEE(null);
  const rootRef = useRefEE(null);
  const zoneReorderRef = useRefEE(null); // tracks toIdx during zone-reorder drag
  // Last Y-fit window computed while NOT dragging; reused (frozen) during a drag
  // so the grabbed point doesn't slide under a rescaling axis. See the autofit
  // block in the render body.
  const yFitFrozenRef = useRefEE(null);
  const [envClipboard, setEnvClipboard] = useStateEE(_envClipboard);

  /* Arrow-key nudge coordination with the timeline clip-nudge (app.jsx). Both
     live on window keydown; this shared ref lets app.jsx defer Left/Right when
     the envelope editor owns the interaction, independent of listener order.
     `arrowGestureRef` collapses a held-key run into one undo step. */
  const arrowGestureRef = useRefEE(false);
  const _localArrowState = useRefEE({ focused: false, singleBPSelected: false });
  const arrowState = arrowOwnerRef || _localArrowState;

  /* undo/redo handled globally (TopBar + ⌘Z) — gestures bracket via window.PGEHistory */

  /* ---- side column width sync with timeline ---- */
  const [headW, setHeadW] = useStateEE(() => {
    const stored = parseFloat(localStorage.getItem("pge-split-tl-heads"));
    return (stored > 0) ? stored : 220;
  });
  useEffectEE(() => {
    function pickHead() {return document.querySelector(".lanes-head");}
    let head = pickHead();
    function update() {if (head) setHeadW(head.getBoundingClientRect().width);}
    if (!head) {
      const t = setTimeout(() => {
        head = pickHead();
        if (head) {
          update();
          const ro = new ResizeObserver(update);
          ro.observe(head);
        }
      }, 0);
      return () => clearTimeout(t);
    }
    update();
    const ro = new ResizeObserver(update);
    ro.observe(head);
    return () => ro.disconnect();
  }, []);

  /* ---- keep a valid selection ---- */
  useEffectEE(() => {
    if (!envelopes.length) {setSelectedKey(null);return;}
    if (!envelopes.find((e) => e.key === selectedKey)) setSelectedKey(envelopes[0].key);
  }, [stream && stream.id, envelopes.map((e) => e.key).join(",")]);

  /* ---- external focus request from Inspector ----
     React only to focusKey changes, NOT to envelopes. focusKey carries a
     unique Date.now() suffix per Inspector click, so it changes exactly when
     the user requests a focus. Keeping `envelopes` in the deps re-ran this on
     every stream edit (envelopes is memoized on [stream]); since focusKey is
     never cleared, editing an envelope reached via the side-head selector
     would snap selection back to the last Inspector-focused param. */
  useEffectEE(() => {
    if (!focusKey) return;
    const key = focusKey.split(":")[0];
    if (envelopes.find((e) => e.key === key)) setSelectedKey(key);
  }, [focusKey]);

  /* clear selected block/bp/zone on stream/env switch */
  useEffectEE(() => {setSelectedBlock(null);setSelectedBP(null);setSelectedPattern(null);setSelectedZone(null);}, [stream && stream.id, selectedKey]);

  /* ---- viewport size ---- */
  const [vp, setVp] = useStateEE({ w: 1200, h: 200 });
  useEffectEE(() => {
    const body = bodyRef.current;if (!body) return;
    const upd = () => setVp({ w: body.clientWidth || 1200, h: body.clientHeight || 200 });
    upd();
    const ro = new ResizeObserver(upd);
    ro.observe(body);
    return () => ro.disconnect();
  }, [stream?.id]);

  /* ---- keyboard: Backspace/Delete removes selected breakpoint or loop ---- */
  useEffectEE(() => {
    function onKey(e) {
      if (e.key !== "Backspace" && e.key !== "Delete") return;
      const t = e.target;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      if (selectedBP == null && selectedBlock == null && selectedPattern == null) return;
      if (!stream) return;
      const envs = listEnvelopes(stream, sampleDur);
      const e2 = envs.find((x) => x.key === selectedKey) || envs[0];
      if (!e2) return;
      const PGEEnv = window.PGEEnv;
      const curRaw = getNested(stream, e2.path) || [];
      const curWrap = PGEEnv.unwrapEnv(curRaw);
      const cur = PGEEnv.desugarBPGroups(curWrap.items);
      const commitCur = (next) => onChange(patchForPath(stream, e2.path,
        PGEEnv.wrapEnv(PGEEnv.resugarBPGroups(next, curWrap.interp || "linear", curRaw), curWrap.interp, curRaw)));
      e.preventDefault();
      if (selectedPattern != null) {
        // Delete a single pattern point inside a loop block. Refuse to drop
        // endpoints (xPct 0 / 100) or to leave fewer than 2 points.
        const { blockIdx, patIdx } = selectedPattern;
        const block = cur[blockIdx];
        if (!block || !PGEEnv.isCompactBlock(block)) {setSelectedPattern(null);return;}
        const pattern = block[0];
        if (patIdx === 0 || patIdx === pattern.length - 1) return;
        if (pattern.length <= 2) return;
        const newPattern = pattern.filter((_, i) => i !== patIdx);
        const newBlock = block.slice();
        newBlock[0] = newPattern;
        const next = cur.map((it, i) => i === blockIdx ? newBlock : it);
        commitCur(next);
        setSelectedPattern(null);
      } else if (selectedBP != null) {
        // Allow deletion unless it would leave the envelope without any
        // standalone BP AND without any loop block (i.e. truly empty).
        const next = cur.filter((_, i) => i !== selectedBP);
        // Rifiuto senza deselezionare: deselezionare toglie anche l'elemento su
        // cui si stava agendo. Qui il pannello non c'e' affatto e Delete e'
        // completamente muto, quindi almeno la selezione resta dov'era; nel
        // ramo del blocco la deselezione chiuderebbe il pannello, cioe' l'unico
        // posto in cui lo stato "svuoterebbe" si legge — dal bottone
        // disabilitato, non dal suo title, che sui bottoni disabled Chrome e
        // Safari non mostrano (cfr. envelope_editor.css). Come il dblclick,
        // che si limita al return.
        if (wouldEmptyEnv(next)) return;
        commitCur(next);
        setSelectedBP(null);
      } else if (selectedBlock != null) {
        // Stesso guard del ramo qui sopra: un envelope fatto di UN solo blocco
        // loop si svuotava premendo Delete, e `[]` e' esattamente il corpo che
        // il motore rifiuta da PGE #209 — l'editor produceva da solo lo YAML
        // che questa PR insegna a segnalare.
        const next = cur.filter((_, i) => i !== selectedBlock);
        if (wouldEmptyEnv(next)) return;
        commitCur(next);
        setSelectedBlock(null);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [stream, sampleDur, selectedKey, selectedBP, selectedBlock, selectedPattern]);

  useEffectEE(() => {
    function onDown(e) { if (e.key === "Shift") setShiftHeld(true); }
    function onUp(e)   { if (e.key === "Shift") setShiftHeld(false); }
    window.addEventListener("keydown", onDown);
    window.addEventListener("keyup", onUp);
    return () => { window.removeEventListener("keydown", onDown); window.removeEventListener("keyup", onUp); };
  }, []);

  /* ---- arrow-nudge focus: the editor "owns" the arrows after a pointerdown
     inside it, and loses them once the pointer goes to the timeline/elsewhere.
     Capture phase so we see the event before any stopPropagation in handlers. */
  useEffectEE(() => {
    function onPointerDown(e) {
      arrowState.current.focused = !!(rootRef.current && rootRef.current.contains(e.target));
    }
    window.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      // release ownership on unmount so a hidden editor never keeps app.jsx
      // deferring the timeline clip-nudge.
      arrowState.current.focused = false;
      arrowState.current.singleBPSelected = false;
    };
  }, []);

  /* publish "exactly one standalone breakpoint is selected" for app.jsx */
  useEffectEE(() => {
    arrowState.current.singleBPSelected =
      selectedBP != null && selectedBlock == null && selectedPattern == null;
  }, [selectedBP, selectedBlock, selectedPattern]);

  /* ---- keyboard: arrow keys nudge the selected breakpoint ----
     ↑/↓ = value, ←/→ = time; step 0.1 (default) · 1 (shift) · 0.01 (alt),
     mirroring the timeline clip-nudge. Time clamps to the neighbouring BPs,
     value to the parameter range; the whole held-key run is one undo step. */
  useEffectEE(() => {
    function onKey(e) {
      if (e.key !== "ArrowUp" && e.key !== "ArrowDown" && e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      if (!arrowState.current.focused) return;
      if (selectedBP == null || selectedBlock != null || selectedPattern != null) return;
      if (!stream) return;
      const t = e.target;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      const PGEEnv = window.PGEEnv;
      const envs = listEnvelopes(stream, sampleDur);
      const e2 = envs.find((x) => x.key === selectedKey) || envs[0];
      if (!e2) return;
      const _raw = getNested(stream, e2.path) || [];
      const _w = PGEEnv.unwrapEnv(_raw);
      const items = PGEEnv.desugarBPGroups(_w.items);
      const interp = _w.interp;
      if (!PGEEnv.isBreakpoint(items[selectedBP])) return;

      // We own this key — block the timeline clip-nudge even at a clamp boundary.
      e.preventDefault();
      const step = e.shiftKey ? 1 : e.altKey ? 0.01 : 0.1;
      const axis = (e.key === "ArrowLeft" || e.key === "ArrowRight") ? "time" : "value";
      const delta = (e.key === "ArrowLeft" || e.key === "ArrowDown") ? -step : step;
      const yPrec = e2.integer ? 0 : (e2.fine ? 4 : 2);
      const next = window.PGEEnvUtils.nudgeBreakpoint(items, selectedBP, axis, delta, {
        hardMin: e2.hardMin, hardMax: e2.hardMax, xPrec: 4, yPrec,
        // Dominio discreto (read_direction): sull'asse valore la freccia
        // sceglie lo stato, non sposta di un passo. Riceve il delta apposta —
        // vedi nudgeBreakpoint.
        snapYFromDelta: window.PGEEnvUtils.snapForDomain(e2.domain),
      });
      if (next === items) return; // clamped to no movement → no commit, no undo entry
      if (!arrowGestureRef.current) {
        arrowGestureRef.current = true;
        if (window.PGEHistory) window.PGEHistory.beginGesture();
      }
      onChange(patchForPath(stream, e2.path,
        PGEEnv.wrapEnv(PGEEnv.resugarBPGroups(next, interp || "linear", _raw), interp, _raw)));
    }
    function onKeyUp(e) {
      if ((e.key === "ArrowUp" || e.key === "ArrowDown" || e.key === "ArrowLeft" || e.key === "ArrowRight") &&
          arrowGestureRef.current) {
        arrowGestureRef.current = false;
        if (window.PGEHistory) window.PGEHistory.endGesture();
      }
    }
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [stream, sampleDur, selectedKey, selectedBP, selectedBlock, selectedPattern]);

  /* ============ Envelope model — computed before early returns so hook count is stable ============ */
  const env = envelopes.find((e) => e.key === selectedKey) || envelopes[0];
  const isNormalized = stream ? stream.timeMode === "normalized" : false;
  const PGEEnv = window.PGEEnv;
  const rawEnvRaw = (stream && env) ? getNested(stream, env.path) : null;
  const _wrap = rawEnvRaw ? PGEEnv.unwrapEnv(rawEnvRaw) : { items: [], interp: null };
  /* BP group [points, interp] (PGE #64): l'editor lavora sulla forma DESUGARATA
     — il group interp diventa il type esplicito dei punti interni (3-tuple
     della #54), così tutti gli indici piatti (selezione, drag, zone) restano
     stabili. commit() ricompatta via resugarBPGroups, che riceve il valore
     da cui gli item vengono e ne riporta le zone: lo YAML mantiene la forma
     a gruppi, e una zona sul bordo di un salto resta zona, che per il motore
     non e' solo grafia (envelope-loops.js, "desugar / resugar"). */
  const rawEnv = PGEEnv.desugarBPGroups(_wrap.items);
  const globalInterp = _wrap.interp;
  /* L'interp che vale quando l'envelope non ne dichiara uno. Per tutti i
     parametri è `linear`, il default del motore; per read_direction è `step`,
     che il motore IMPONE (PGE #207) — l'envelope si scrive come una spezzata
     qualsiasi e il gradino non va scritto. Senza questo il disegno mostrerebbe
     rampe fra +1 e -1 che il render non produce mai: l'anteprima mentirebbe
     esattamente sul parametro il cui unico contenuto è dove cambia il verso. */
  const defaultInterp = (env && env.domain === "direction") ? "step" : "linear";
  /* Su un dominio discreto l'interp non è una scelta: `linear` e `cubic` sono
     errori duri del motore, non curve peggiori. I selettori spariscono invece
     di offrire due opzioni su tre che non renderizzano. */
  const interpIsFixed = defaultInterp !== "linear";
  const interpTypes = interpIsFixed
    ? _INTERP_TYPES.filter((o) => o.val === defaultInterp) : _INTERP_TYPES;
  /* L'interp con cui il motore SUONA i segmenti senza tipo suo: il globale
     com'e' scritto (`globalInterp`, che per una lista e' lo slot 3 del primo
     blocco che ne dichiara uno, #191), o quello che il motore impone a
     read_direction. E' quello che si disegna e si legge sotto il cursore;
     quello che si SCRIVE resta `globalInterp`, perche' lo step imposto il
     YAML non lo porta. */
  const drawInterp = interpIsFixed ? defaultInterp : (globalInterp || "linear");
  /* La lettura e' una sola, envExpand (envelope-loops.js): gli item come li
     legge il builder, BP group interi — il primo punto di un gruppo che cade
     sul punto prima il motore lo sposta, un breakpoint nudo no — dentro un
     dict col tipo globale, cosi' expandMixed tagga col globale i punti senza
     tipo suo, in ogni forma; e blocks.originalIdx tradotto negli indici di
     rawEnv, che e' desugarato. Gli schizzi delle righe (envSketch) e la
     parita' leggono per la stessa via. */
  const exp = useMemoEE(() => {
    if (!rawEnvRaw) return { points: [], cycles: [], blocks: [], globalInterp: drawInterp, perPoint: false };
    return PGEEnv.envExpand(rawEnvRaw, interpIsFixed ? defaultInterp : null);
  }, [rawEnvRaw, interpIsFixed, defaultInterp]);
  /* La forma dell'envelope aperto (PGE #211, #180), sul valore GREZZO: il
     motore giudica quello che c'e' nello YAML, non la forma desugarata su cui
     lavora l'editor. Muta sulle voci inerti, come il tab Raw: il motore non
     le costruisce, quindi non le rifiuta. */
  const shapeErr = (rawEnvRaw && env && !env.inert) ? PGEEnv.envShapeError(rawEnvRaw) : null;
  const blockByOrig = useMemoEE(() => {
    const m = new Map();
    exp.blocks.forEach((b) => m.set(b.originalIdx, { ...b, raw: rawEnv[b.originalIdx] }));
    return m;
  }, [exp, rawEnv]);
  const macroZones = useMemoEE(() => {
    const zones = [];
    let cursor = 0;
    let curBP = null;
    for (let i = 0; i < rawEnv.length; i++) {
      const it = rawEnv[i];
      if (PGEEnv.isBreakpoint(it)) {
        if (!curBP) {
          curBP = { kind: "bps", indices: [], start: cursor };
          zones.push(curBP);
        }
        curBP.indices.push(i);
      } else if (PGEEnv.isCompactBlock(it)) {
        if (curBP) {
          curBP.end = rawEnv[curBP.indices[curBP.indices.length - 1]][0];
          cursor = curBP.end;
          curBP = null;
        }
        zones.push({ kind: "loop", index: i, start: cursor, end: it[1] });
        cursor = it[1];
      }
    }
    if (curBP) {
      curBP.end = rawEnv[curBP.indices[curBP.indices.length - 1]][0];
      cursor = curBP.end;
    }
    if (cursor < 1 - 1e-6) {
      zones.push({ kind: "empty", start: cursor, end: 1 });
    } else if (zones.length > 0) {
      zones.push({ kind: "empty", start: 1, end: 1 });
    }
    return zones;
  }, [rawEnv]);

  /* ---- interp effettiva di una macrozona bps (BP group, PGE #64) ----
     null con meno di 2 punti (nessun segmento interno); "mixed" quando i
     segmenti interni non condividono lo stesso type effettivo. */
  function zoneEffInterp(zone) {
    if (!zone || zone.kind !== "bps" || zone.indices.length < 2) return null;
    const g = drawInterp;
    const effs = zone.indices.slice(0, -1).map((i) => {
      const it = rawEnv[i];
      return (it && typeof it[2] === "string") ? it[2] : g;
    });
    return effs.every((t) => t === effs[0]) ? effs[0] : "mixed";
  }

  /* selectedBlockObj / selZoneObj and their side-effect must live before any
     early return so that hook call count stays stable across renders. */
  const selectedBlockObj = selectedBlock != null ? blockByOrig.get(selectedBlock) : null;
  const selZoneObj = (() => {
    const z = selectedZone != null ? macroZones[selectedZone] : null;
    return (z && z.kind === "bps" && z.indices.length >= 2) ? z : null;
  })();
  useEffectEE(() => { onLoopPanelChange?.(selectedBlockObj != null || selZoneObj != null); }, [selectedBlockObj != null, selZoneObj != null]);

  function handleCopyEnv() {
    const clip = { sourceStreamId: stream.id, sourceParam: env.key,
                   srcHardMin: env.hardMin, srcHardMax: env.hardMax,
                   rawEnv: JSON.parse(JSON.stringify(rawEnvRaw)) };
    _envClipboard = clip;
    setEnvClipboard(clip);
  }

  function handlePasteEnv() {
    if (!envClipboard) return;
    const { items: srcItems, interp } = window.PGEEnv.unwrapEnv(JSON.parse(JSON.stringify(envClipboard.rawEnv)));
    const remapped = remapEnvY(srcItems, envClipboard.srcHardMin, envClipboard.srcHardMax, env.hardMin, env.hardMax);
    // Le chiavi del dict (time_unit) vengono dalla SORGENTE: sono i suoi
    // punti, e i loro tempi sono nella sua unita'. Le zone pure: il resugar
    // le riporta dagli appunti, che hanno la struttura di `remapped`.
    const next = window.PGEEnv.wrapEnv(
      window.PGEEnv.resugarBPGroups(window.PGEEnv.desugarBPGroups(remapped), interp || "linear", envClipboard.rawEnv),
      interp, envClipboard.rawEnv);
    // Quinta via per scrivere `[]` su un envelope: handleCopyEnv accetta un
    // `rawEnv` vuoto (un array e' truthy), quindi il paste puo' propagare un
    // vuoto gia' esistente. Non ne crea mai uno, ma lo stesso guard vale.
    // Il guard va sugli ITEM, non su `next`: `wrapEnv` per un envelope di soli
    // breakpoint con interp non lineare restituisce il dict {type, points}, e
    // wouldEmptyEnv un dict lo dichiara vuoto — cioe' rifiutava in silenzio
    // proprio la forma che l'editor scrive da solo appena si tocca il
    // selettore di interp in testata.
    if (wouldEmptyEnv(window.PGEEnv.desugarBPGroups(remapped))) return;
    onChange(patchForPath(stream, env.path, next));
  }

  /* ============ Empty states ============ */
  if (!stream) {
    return (
      <div className="pge-envedit">
        <header className="ee-head">
          <Icon name="sliders" size={12} />
          <span className="ee-title">Envelopes</span>
          <span className="ee-meta">— no stream selected —</span>
        </header>
        <div className="ee-row">
          <div className="ee-side" style={{ width: headW }}>
            <div className="ee-side-empty mono">no stream</div>
          </div>
          <div className="ee-empty">
            <div className="ee-empty-icon"><Icon name="sliders" size={22} /></div>
            <div>select a stream in the timeline to edit its envelopes</div>
          </div>
        </div>
      </div>);

  }

  if (!env) {
    return (
      <div className="pge-envedit">
        <header className="ee-head">
          <Icon name="sliders" size={12} />
          <span className="ee-title">Envelopes</span>
          <span className="ee-streamtag" style={{ borderColor: stream.color, color: stream.color }}>{stream.id}</span>
          <span style={{ flex: 1 }} />
          <span className="ee-meta">no envelope parameters</span>
        </header>
        <div className="ee-row">
          <div className="ee-side" style={{ width: headW }}>
            <div className="ee-side-streamtag" style={{ borderColor: stream.color, color: stream.color }}>{stream.id}</div>
            <div className="ee-side-empty mono">— no envelopes —</div>
          </div>
          <div className="ee-empty">
            <div className="ee-empty-icon"><Icon name="sliders" size={22} /></div>
            <div>
              <span style={{ color: "var(--fg-2)" }}>{stream.id}</span> has no parameters in <span style={{ color: "var(--accent)" }}>env</span> mode.
            </div>
            <div className="ee-empty-hint">
              open the Inspector → switch any parameter from <span className="mono">scalar</span> to <span className="mono" style={{ color: "var(--accent)" }}>env</span> to start drawing its automation here.
            </div>
          </div>
        </div>
      </div>);

  }
  /* ============ Layout ============ */
  const totalW = Math.max(40, vp.w);
  const H = vp.h;
  const LOOP_BAND_H = 24;
  const PAD_T = 8 + LOOP_BAND_H + 20;
  const PAD_B = 16;
  const PAD_L = 6,PAD_R = 6;
  const innerH = Math.max(40, H - PAD_T - PAD_B);
  const innerW = Math.max(40, totalW - PAD_L - PAD_R);

  /* Y autofit — fit all expanded points + raw breakpoints */
  // Fit the Y window to the actual point values (readability), clamped to the
  // dynamic [hardMin,hardMax]. computeYFit lives in envelope-utils.js (node-
  // tested). Live while idle — so opening a param or a discrete edit refits at
  // once — and frozen to the last idle window for the duration of a drag.
  const _yVals = exp.points.length ? exp.points.map((p) => p[1]) : [];
  const _liveFit = window.PGEEnvUtils.computeYFit(_yVals, {
    visMin: env.visMin, visMax: env.visMax,
    hardMin: env.hardMin, hardMax: env.hardMax, fine: env.fine,
  });
  if (!dragging) yFitFrozenRef.current = _liveFit;
  const _fit = (dragging && yFitFrozenRef.current) ? yFitFrozenRef.current : _liveFit;
  let ymin = _fit.ymin, ymax = _fit.ymax;

  function xOf(bpX) {return PAD_L + bpX * innerW;}
  function bpXofXPx(xPx) {return (xPx - PAD_L) / innerW;}
  function yOf(val) {return PAD_T + (1 - (val - ymin) / (ymax - ymin)) * innerH;}
  function valOfY(yPx) {return ymin + (1 - (yPx - PAD_T) / innerH) * (ymax - ymin);}

  const xPrec = 4;
  const yPrec = env.integer ? 0 : (env.fine ? 4 : 2);
  const xMin = 0,xMax = 1;

  /* Ogni y prodotto dal puntatore passa di qui. Su un parametro continuo è il
     clamp di sempre; su un dominio discreto (read_direction, PGE #207) è uno
     SNAP: il motore rifiuta gli intermedi al parse invece di clamparli, quindi
     trascinare a 0.4 produrrebbe YAML che non renderizza. Snappare al segno
     significa che il punto si aggancia al verso più vicino mentre lo si
     trascina — il gesto resta continuo, il valore no. */
  const snapY = window.PGEEnvUtils.snapForDomain(env.domain);
  const clampY = (v) => snapY ? snapY(v) : Math.max(env.hardMin, Math.min(env.hardMax, v));

  /* time grid */
  const ticks = [];
  for (let i = 0; i <= 10; i++) {
    const v = +(i / 10).toFixed(4);
    ticks.push({ s: v, major: i % (10 / 4) === 0 || i === 10, x: xOf(v) });
  }
  const fmtTimeTick = (v) => v === 0 ? "0" : v === 1 ? "1" : v.toFixed(1);

  /* y ticks */
  const Y_DIV = 4;
  const yTicks = [];
  for (let i = 0; i <= Y_DIV; i++) {
    const v = ymin + i / Y_DIV * (ymax - ymin);
    yTicks.push({ v, y: yOf(v) });
  }

  const streamX0 = xOf(0);
  const streamX1 = xOf(1);

  /* ============ Interactions ============ */
  function commit(next) {
    const resugared = PGEEnv.resugarBPGroups(next, globalInterp || "linear", rawEnvRaw);
    onChange(patchForPath(stream, env.path, PGEEnv.wrapEnv(resugared, globalInterp, rawEnvRaw)));
  }
  function commitWithInterp(nextItems, nextInterp) {
    const resugared = PGEEnv.resugarBPGroups(nextItems, nextInterp || "linear", rawEnvRaw);
    onChange(patchForPath(stream, env.path, PGEEnv.wrapEnv(resugared, nextInterp, rawEnvRaw)));
  }
  function beginDragHistory() {if (window.PGEHistory) window.PGEHistory.beginGesture();}
  function endDragHistory() {if (window.PGEHistory) window.PGEHistory.endGesture();}

  /* ----- segment interpolation context menu ----- */
  function openSegCtxMenu(e, seg) {
    if (!e.shiftKey) return;
    e.preventDefault();
    e.stopPropagation();
    const svgRect = svgRef.current ? svgRef.current.getBoundingClientRect() : { left: 0, top: 0, height: 9999, width: 9999 };
    const x = seg.midX;
    const y = seg.midY;
    const MENU_W = 110, MENU_H = 96;
    const flipX = x + MENU_W > svgRect.width;
    const flipY = y + MENU_H > svgRect.height;
    setCtxMenu({ ...seg, x, y, flipX, flipY });
  }
  function applySegInterp(type) {
    if (!ctxMenu) return;
    if (ctxMenu.kind === "loop") {
      /* Un punto del pattern senza tag segue il GLOBALE, non lo slot 3 del
         blocco (#191): e' rispetto a quello che un tag e' ridondante. Il
         blocco si ricopia slot per slot — ricostruirlo coi soli slot non
         nulli faceva scivolare la distribuzione nello slot dell'interp quando
         questo era null, e perdeva `wrap` (slot 5). */
      const { blockOrigIdx, patIdx } = ctxMenu;
      const g = globalInterp || defaultInterp;
      const newItems = rawEnv.map((it, i) => {
        if (i !== blockOrigIdx || !PGEEnv.isCompactBlock(it)) return it;
        const nb = it.slice();
        nb[0] = it[0].map((pt, pi) => {
          if (pi !== patIdx) return pt;
          if (type === g) return [pt[0], pt[1]];
          return [pt[0], pt[1], type];
        });
        return nb;
      });
      commit(newItems);
    } else {
      const { bpOrigIdx } = ctxMenu;
      const effectiveDefault = globalInterp || defaultInterp;
      const newItems = rawEnv.map((it, i) => {
        if (i !== bpOrigIdx || !PGEEnv.isBreakpoint(it)) return it;
        if (type === effectiveDefault) return [it[0], it[1]];
        return [it[0], it[1], type];
      });
      commit(newItems);
    }
    setCtxMenu(null);
  }

  /* ----- standard breakpoint drag ----- */
  function startBPDrag(e, idx) {
    e.preventDefault();e.stopPropagation();
    setDragging({ kind: "bp", idx });
    setSelectedBP(idx);
    setSelectedBlock(null);
    setSelectedPattern(null);
    setSelectedZone(null);
    beginDragHistory();
    const svg = svgRef.current;
    const rect = svg.getBoundingClientRect();
    document.body.style.cursor = "grabbing";
    document.body.style.userSelect = "none";

    // neighbour indices in the FLAT list of standard breakpoints
    const flatBPIndices = rawEnv.map((it, i) => PGEEnv.isBreakpoint(it) ? i : -1).filter((i) => i >= 0);
    const myPos = flatBPIndices.indexOf(idx);
    const prevBP = myPos > 0 ? rawEnv[flatBPIndices[myPos - 1]] : null;
    const nextBP = myPos < flatBPIndices.length - 1 ? rawEnv[flatBPIndices[myPos + 1]] : null;

    function move(ev) {
      const xPx = ev.clientX - rect.left;
      const yPx = ev.clientY - rect.top;
      const xStep = 0.001;
      let newX = bpXofXPx(xPx);
      const lo = prevBP ? prevBP[0] + xStep : xMin;
      const hi = nextBP ? nextBP[0] - xStep : xMax;
      newX = Math.max(lo, Math.min(hi, newX));
      let newVal = valOfY(yPx);
      newVal = clampY(newVal);
      // Shift = aggancio alla griglia dei valori "tondi". Su un dominio
      // discreto non c'è griglia più fitta dei due valori stessi, e passare di
      // qui potrebbe solo allontanarsene.
      if (ev.shiftKey && !snapY) {
        const niceY = [0.001, 0.005, 0.01, 0.05, 0.1, 0.5, 1, 5, 10, 50, 100, 500, 1000];
        let s = niceY[0];
        for (const n of niceY) {if (n * 10 >= ymax - ymin) {s = n;break;}}
        newVal = Math.round(newVal / s) * s;
      }
      const updated = rawEnv.map((it, i) => {
        if (i !== idx) return it;
        const bp = [+newX.toFixed(xPrec), +newVal.toFixed(yPrec)];
        if (it.length >= 3) bp.push(it[2]);
        return bp;
      });
      commit(updated);
    }
    function up() {
      setDragging(null);
      endDragHistory();
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    }
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  /* ----- keyboard-typed edit of the selected breakpoint's x / y -----
     Drives the editable coordinate boxes in the side column. Same clamps as
     the drag: x to the neighbouring BPs inside [0,1], y to [hardMin,hardMax].
     One commit = one undo step. */
  function setBPCoord(axis, raw) {
    if (selectedBP == null) return;
    const cur = rawEnv[selectedBP];
    if (!PGEEnv.isBreakpoint(cur)) return;
    if (!Number.isFinite(raw)) return;
    let newX = cur[0], newVal = cur[1];
    if (axis === "x") {
      const xStep = 0.001;
      const flatBPIndices = rawEnv.map((it, i) => PGEEnv.isBreakpoint(it) ? i : -1).filter((i) => i >= 0);
      const myPos = flatBPIndices.indexOf(selectedBP);
      const prevBP = myPos > 0 ? rawEnv[flatBPIndices[myPos - 1]] : null;
      const nextBP = myPos < flatBPIndices.length - 1 ? rawEnv[flatBPIndices[myPos + 1]] : null;
      const lo = prevBP ? prevBP[0] + xStep : xMin;
      const hi = nextBP ? nextBP[0] - xStep : xMax;
      newX = Math.max(lo, Math.min(hi, raw));
    } else {
      newVal = clampY(raw);
    }
    const updated = rawEnv.map((it, i) => {
      if (i !== selectedBP) return it;
      const bp = [+newX.toFixed(xPrec), +newVal.toFixed(yPrec)];
      if (it.length >= 3) bp.push(it[2]);
      return bp;
    });
    commit(updated);
  }

  /* ----- pattern point drag (inside loop's first cycle) ----- */
  function startPatternDrag(e, blockOrigIdx, patIdx) {
    e.preventDefault();e.stopPropagation();
    setDragging({ kind: "pat", blockOrigIdx, patIdx });
    setSelectedPattern({ blockIdx: blockOrigIdx, patIdx });
    setSelectedBlock(null);
    setSelectedBP(null);
    setSelectedZone(null);
    beginDragHistory();
    const svg = svgRef.current;
    const rect = svg.getBoundingClientRect();
    document.body.style.cursor = "grabbing";
    document.body.style.userSelect = "none";
    const block = blockByOrig.get(blockOrigIdx);
    const firstCycle = block.cycles[0];
    const cycT = firstCycle.end - firstCycle.start; // duration of first cycle (timeline x units)

    function move(ev) {
      const xPx = ev.clientX - rect.left;
      const yPx = ev.clientY - rect.top;
      const tx = bpXofXPx(xPx); // [0,1] envelope x
      // map to pattern percent [0,100] within the cycle
      let xPct = (tx - firstCycle.start) / cycT * 100;
      const pattern = block.raw[0];
      const prev = patIdx > 0 ? pattern[patIdx - 1][0] : 0;
      const next = patIdx < pattern.length - 1 ? pattern[patIdx + 1][0] : 100;
      if (patIdx === 0) xPct = 0;else
      if (patIdx === pattern.length - 1) xPct = 100;else
      xPct = Math.max(prev + 0.1, Math.min(next - 0.1, xPct));
      let newVal = valOfY(yPx);
      newVal = clampY(newVal);
      const newPattern = pattern.map((p, i) => i === patIdx ?
      (p.length >= 3 ? [+xPct.toFixed(2), +newVal.toFixed(yPrec), p[2]] : [+xPct.toFixed(2), +newVal.toFixed(yPrec)]) : p);
      // Il blocco si copia e cambia solo il pattern. Ricostruito slot per slot
      // (0..4) perdeva `wrap`, lo slot 5: il difetto dei setter del pannello
      // del loop e del menu del segmento (#191), che qui era rimasto.
      const newBlock = block.raw.slice();
      newBlock[0] = newPattern;
      const updated = rawEnv.map((it, i) => i === blockOrigIdx ? newBlock : it);
      commit(updated);
    }
    function up() {
      setDragging(null);
      endDragHistory();
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    }
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  /* ----- loop end_time drag ----- */
  function startLoopEndDrag(e, blockOrigIdx) {
    e.preventDefault();e.stopPropagation();
    setDragging({ kind: "end", blockOrigIdx });
    setSelectedBlock(blockOrigIdx);
    setSelectedBP(null);
    setSelectedPattern(null);
    setSelectedZone(null);
    beginDragHistory();
    const svg = svgRef.current;
    const rect = svg.getBoundingClientRect();
    document.body.style.cursor = "ew-resize";
    document.body.style.userSelect = "none";

    function move(ev) {
      const xPx = ev.clientX - rect.left;
      let nx = bpXofXPx(xPx);
      const block = blockByOrig.get(blockOrigIdx);
      // find next standard BP or end of envelope
      let hi = 1;
      for (let i = blockOrigIdx + 1; i < rawEnv.length; i++) {
        if (PGEEnv.isBreakpoint(rawEnv[i])) {hi = rawEnv[i][0] - 0.001;break;}
        if (PGEEnv.isCompactBlock(rawEnv[i])) {hi = rawEnv[i][1] - 0.001;break;}
      }
      nx = Math.max(block.start + 0.01, Math.min(hi, nx));
      const newBlock = block.raw.slice();
      newBlock[1] = +nx.toFixed(4);
      const updated = rawEnv.map((it, i) => i === blockOrigIdx ? newBlock : it);
      commit(updated);
    }
    function up() {
      setDragging(null);
      endDragHistory();
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    }
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  /* ----- dbl click on canvas: add bp; on bp / pattern pt: delete ----- */
  function onCanvasDblClick(e) {
    const tgt = e.target;
    if (tgt && tgt.classList && tgt.classList.contains("ee-bp")) {
      const idx = +tgt.dataset.idx;
      const next = rawEnv.filter((_, i) => i !== idx);
      // Quarta via di cancellazione: stesso guard delle altre tre, non una
      // copia del conteggio.
      if (wouldEmptyEnv(next)) return;
      commit(next);
      return;
    }
    if (tgt && tgt.classList && tgt.classList.contains("ee-pat-handle")) {
      const blockIdx = +tgt.dataset.block;
      const patIdx = +tgt.dataset.pat;
      const block = blockByOrig.get(blockIdx);
      if (!block) return;
      const pattern = block.raw[0];
      // patterns must keep their endpoints (xPct 0 and 100) — refuse to delete those,
      // and don't drop below 2 points (a loop needs at least start + end).
      if (patIdx === 0 || patIdx === pattern.length - 1) return;
      if (pattern.length <= 2) return;
      const newPattern = pattern.filter((_, i) => i !== patIdx);
      const newBlock = block.raw.slice();
      newBlock[0] = newPattern;
      const next = rawEnv.map((it, i) => i === blockIdx ? newBlock : it);
      commit(next);
      return;
    }
    const rect = svgRef.current.getBoundingClientRect();
    const xPx = e.clientX - rect.left;
    const yPx = e.clientY - rect.top;
    if (yPx < PAD_T) return; // ignore loop band
    const x = Math.max(xMin, Math.min(xMax, bpXofXPx(xPx)));
    const val = clampY(valOfY(yPx));

    // If the click landed *inside* a loop block's x-range, add a new pattern
    // point to that block instead of a standalone breakpoint. The new point
    // is positioned by mapping the click into the *first cycle's* xPct space
    // (patterns are defined once per block, in cycle-local 0..100 coords).
    const hostBlock = exp.blocks.find((b) => x >= b.start && x <= b.end);
    if (hostBlock) {
      const cyc = hostBlock.cycles.find((c) => x >= c.start && x <= c.end) || hostBlock.cycles[0];
      const cycDur = Math.max(1e-9, cyc.end - cyc.start);
      let xPct = (x - cyc.start) / cycDur * 100;
      // raw[] is only populated on blockByOrig — use the raw env item directly
      const rawBlock = rawEnv[hostBlock.originalIdx];
      const pattern = rawBlock[0];
      const minPct = 0.1, maxPct = 99.9;
      // collision guard — don't drop a duplicate within 0.5% of an existing point
      const COLLIDE = 0.5;
      if (pattern.some((p) => Math.abs(p[0] - xPct) < COLLIDE)) return;
      xPct = Math.max(minPct, Math.min(maxPct, xPct));
      // Il punto prende il tipo del punto prima, come il breakpoint nudo qui
      // sotto (PGEEnv.insertPatternPoint): da #191 l'interp del blocco sta nei
      // tag del pattern, e un punto senza tag seguiva il globale — la meta'
      // del segmento dopo il punto cambiava suono.
      const ins = PGEEnv.insertPatternPoint(pattern, +xPct.toFixed(2), +val.toFixed(yPrec));
      const newBlock = rawBlock.slice();
      newBlock[0] = ins.pattern;
      const next = rawEnv.map((it, i) => i === hostBlock.originalIdx ? newBlock : it);
      commit(next);
      setSelectedPattern({ blockIdx: hostBlock.originalIdx, patIdx: ins.index });
      setSelectedBlock(null);
      setSelectedBP(null);
      return;
    }

    // Otherwise: insert a standalone breakpoint, preserving the order of
    // standard BPs and the position of any loop blocks.
    const newBP = [+x.toFixed(xPrec), +val.toFixed(yPrec)];
    let insertAt = rawEnv.length;
    for (let i = 0; i < rawEnv.length; i++) {
      if (PGEEnv.isBreakpoint(rawEnv[i]) && rawEnv[i][0] > x) {insertAt = i;break;}
      if (PGEEnv.isCompactBlock(rawEnv[i]) && rawEnv[i][1] > x) {insertAt = i;break;}
    }
    // Se il punto spezza un segmento con interp esplicita (zona BP group /
    // per-point #54), eredita il type del BP a sinistra: entrambe le metà
    // del segmento conservano l'interp e la zona resta uniforme.
    let leftBP = null;
    for (let i = insertAt - 1; i >= 0; i--) {
      if (PGEEnv.isBreakpoint(rawEnv[i])) { leftBP = rawEnv[i]; break; }
      if (PGEEnv.isCompactBlock(rawEnv[i])) break;
    }
    if (leftBP && typeof leftBP[2] === "string") newBP.push(leftBP[2]);
    const next = [...rawEnv];
    next.splice(insertAt, 0, newBP);
    commit(next);
  }

  function rescaleZoneItems(env, zone, newStart, newEnd) {
    if (zone.kind === "empty") return env;
    const oldStart = zone.start, oldEnd = zone.end;
    const oldLen = oldEnd - oldStart;
    if (zone.kind === "bps") {
      return env.map((it, i) => {
        if (!zone.indices.includes(i)) return it;
        const nt = oldLen <= 1e-9 ?
          newEnd :
          newStart + (it[0] - oldStart) * (newEnd - newStart) / oldLen;
        const bp = [+nt.toFixed(xPrec), it[1]];
        if (it.length >= 3) bp.push(it[2]);
        return bp;
      });
    }
    if (zone.kind === "loop") {
      return env.map((it, i) => {
        if (i !== zone.index) return it;
        const copy = it.slice();
        copy[1] = +newEnd.toFixed(4);
        return copy;
      });
    }
    return env;
  }

  /* ----- zone boundary drag (rescale two adjacent zones) ----- */
  function startZoneBoundaryDrag(e, leftZone, rightZone) {
    e.preventDefault();
    e.stopPropagation();
    setDragging({ kind: "zone-boundary", at: leftZone.end });
    beginDragHistory();
    const svg = svgRef.current;
    const rect = svg.getBoundingClientRect();
    document.body.style.cursor = "ew-resize";
    document.body.style.userSelect = "none";
    const MIN = 0.005;
    // snapshot original zone bounds so we always remap from the original env
    const origLeft = { ...leftZone };
    const origRight = { ...rightZone };

    function move(ev) {
      const xPx = ev.clientX - rect.left;
      let B = bpXofXPx(xPx);
      B = Math.max(origLeft.start + MIN, Math.min(origRight.end - MIN, B));

      let next = rawEnv;
      next = rescaleZoneItems(next, origLeft, origLeft.start, B);
      next = rescaleZoneItems(next, origRight, B, origRight.end);
      commit(next);
      setDragging({ kind: "zone-boundary", at: B });
    }
    function up() {
      setDragging(null);
      endDragHistory();
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    }
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  /* ----- zone reorder drag ----- */
  function startZoneDrag(e, fromZoneIdx) {
    const zone = macroZones[fromZoneIdx];
    if (!zone || zone.kind === "empty") return;
    e.preventDefault();
    e.stopPropagation();
    setSelectedBlock(null);
    setSelectedBP(null);
    setSelectedPattern(null);
    beginDragHistory();
    zoneReorderRef.current = fromZoneIdx;
    setDragging({ kind: "zone-reorder", fromIdx: fromZoneIdx, toIdx: fromZoneIdx });
    const svg = svgRef.current;
    const rect = svg.getBoundingClientRect();
    document.body.style.cursor = "grabbing";
    document.body.style.userSelect = "none";

    function move(ev) {
      const xNorm = bpXofXPx(ev.clientX - rect.left);
      let toIdx = fromZoneIdx;
      for (let i = 0; i < macroZones.length; i++) {
        const z = macroZones[i];
        if (z.kind === "empty") continue;
        if (xNorm >= z.start && xNorm <= z.end) { toIdx = i; break; }
      }
      zoneReorderRef.current = toIdx;
      setDragging({ kind: "zone-reorder", fromIdx: fromZoneIdx, toIdx });
    }
    function up() {
      const toIdx = zoneReorderRef.current;
      if (toIdx != null && toIdx !== fromZoneIdx) {
        doZoneReorder(fromZoneIdx, toIdx);
        setSelectedZone(null); // gli indici zona cambiano dopo il riordino
      } else if (zone.kind === "bps") {
        // pointerdown+up senza spostamento = click → seleziona la zona
        // (apre il BPZonePanel con il selettore interp per-macrozona)
        setSelectedZone(fromZoneIdx);
      }
      zoneReorderRef.current = null;
      setDragging(null);
      endDragHistory();
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    }
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  function doZoneReorder(fromIdx, toIdx) {
    if (fromIdx === toIdx) return;
    const nonEmpty = macroZones.filter((z) => z.kind !== "empty");
    const fromZone = macroZones[fromIdx];
    const toZone = macroZones[toIdx];
    if (!fromZone || !toZone || fromZone.kind === "empty" || toZone.kind === "empty") return;
    const fi = nonEmpty.indexOf(fromZone);
    const ti = nonEmpty.indexOf(toZone);
    if (fi < 0 || ti < 0) return;

    const newOrder = nonEmpty.slice();
    [newOrder[fi], newOrder[ti]] = [newOrder[ti], newOrder[fi]];

    // compute new time slots — each zone keeps its original duration
    let cursor = 0;
    const slots = newOrder.map((z) => {
      const dur = z.end - z.start;
      const ns = cursor, ne = cursor + dur;
      cursor = ne;
      return { zone: z, ns, ne };
    });

    // remap items to new time range
    const remapped = new Map();
    slots.forEach(({ zone, ns, ne }) => {
      const os = zone.start, oe = zone.end, od = oe - os;
      if (zone.kind === "bps") {
        zone.indices.forEach((i) => {
          const it = rawEnv[i];
          const nt = od <= 1e-9 ? ne : ns + (it[0] - os) * (ne - ns) / od;
          const bpR = [+nt.toFixed(xPrec), it[1]];
          if (it.length >= 3) bpR.push(it[2]);
          remapped.set(i, bpR);
        });
      } else if (zone.kind === "loop") {
        const copy = rawEnv[zone.index].slice();
        copy[1] = +ne.toFixed(4);
        remapped.set(zone.index, copy);
      }
    });

    const next = [];
    slots.forEach(({ zone }) => {
      if (zone.kind === "bps") {
        const bps = zone.indices.map((i) => remapped.get(i));
        bps.sort((a, b) => a[0] - b[0]);
        next.push(...bps);
      } else if (zone.kind === "loop") {
        next.push(remapped.get(zone.index));
      }
    });
    commit(next);
  }

  /* ----- add new loop block ----- */
  /* Behavior:
       - append at end with default block ending at 1.0
       - if there isn't enough room (>=15% free on the right), auto-squeeze
         all existing items proportionally so the new loop gets at least
         MIN_LOOP_WIDTH width. The user can then fine-tune by dragging the
         macro-zone boundaries in the zones bar. */
  function addLoop() {
    let lastT = 0, lastV = 0;
    for (let i = 0; i < rawEnv.length; i++) {
      if (PGEEnv.isBreakpoint(rawEnv[i])) {lastT = rawEnv[i][0];lastV = rawEnv[i][1];} else
      if (PGEEnv.isCompactBlock(rawEnv[i])) {lastT = rawEnv[i][1];lastV = rawEnv[i][0][rawEnv[i][0].length - 1][1];}
    }

    const MIN_LOOP_WIDTH = 0.15;
    let working = rawEnv;
    let blockStart = lastT;
    if (lastT > 1 - MIN_LOOP_WIDTH && lastT > 0) {
      // squeeze prior content into [0, 1 - MIN_LOOP_WIDTH]
      const scale = (1 - MIN_LOOP_WIDTH) / lastT;
      working = rawEnv.map((it) => {
        if (PGEEnv.isBreakpoint(it)) {
          const bpS = [+(it[0] * scale).toFixed(4), it[1]];
          if (it.length >= 3) bpS.push(it[2]);
          return bpS;
        }
        if (PGEEnv.isCompactBlock(it)) {
          const copy = it.slice();
          copy[1] = +(it[1] * scale).toFixed(4);
          return copy;
        }
        return it;
      });
      blockStart = 1 - MIN_LOOP_WIDTH;
    }
    const block = PGEEnv.defaultCompactBlock(working, lastV, {
      hardMin: env.hardMin,
      hardMax: env.hardMax,
      visMin: env.visMin,
      visMax: env.visMax,
    });
    block[1] = 1;
    const next = [...working, block];
    commit(next);
    // select it after commit — index will be next.length - 1
    setSelectedPattern(null);
    setSelectedBP(null);
    setTimeout(() => setSelectedBlock(next.length - 1), 0);
  }

  /* ----- delete selected loop block ----- */
  function deleteSelectedLoop() {
    if (selectedBlock == null) return;
    const next = rawEnv.filter((_, i) => i !== selectedBlock);
    // Il bottone "remove loop" e' l'altra via per svuotare l'envelope: stesso
    // guard della tastiera. Il bottone e' gia' disabilitato in questo caso
    // (`onDeleteBlocked`), questo e' il presidio dietro.
    if (wouldEmptyEnv(next)) return;
    commit(next);
    setSelectedBlock(null);
    setSelectedPattern(null);
  }

  /* ----- update loop block ----- */
  function updateBlock(origIdx, newRaw) {
    const next = rawEnv.map((it, i) => i === origIdx ? newRaw : it);
    commit(next);
  }

  /* ----- set macro-zone interp (BP group, PGE #64) -----
     Tagga i punti interni del run con il type scelto (l'ultimo punto resta
     al default globale: governa il segmento in uscita dalla zona). Il commit
     ricompatta il run uniforme nella forma YAML [points, interp]; scegliere
     il default globale scioglie il gruppo in breakpoint nudi. */
  function setZoneInterp(zone, type) {
    if (!zone || zone.kind !== "bps") return;
    const g = globalInterp || defaultInterp;
    const internal = new Set(zone.indices.slice(0, -1));
    const next = rawEnv.map((it, i) => {
      if (!internal.has(i) || !PGEEnv.isBreakpoint(it)) return it;
      return type === g ? [it[0], it[1]] : [it[0], it[1], type];
    });
    commit(next);
  }

  /* ----- set loop block interp (#191) -----
     Il motore non ha un interp per blocco: lo slot 3 e' il tipo globale (il
     primo dichiarato, nella lista) o niente (nel dict). PGEEnv.setBlockInterp
     lo scrive sui punti interni del pattern, che il motore legge uguale nelle
     due forme — o, se il blocco e' tutto l'envelope, cambia il globale — e
     torna il globale con cui committare. */
  const isDictForm = !!rawEnvRaw && typeof rawEnvRaw === "object" && !Array.isArray(rawEnvRaw);
  function setLoopInterp(blockIdx, type) {
    const res = PGEEnv.setBlockInterp(rawEnv, blockIdx, type, globalInterp, { dict: isDictForm });
    commitWithInterp(res.items, res.interp);
  }
  /* Che cosa fa lo slot 3 scritto nel blocco, quando non e' quello che si
     vede: ignorato (nel dict, o dopo il primo blocco che ne dichiara uno), o
     tipo globale di tutto l'envelope (il primo, se fuori dal blocco c'e'
     altro). Il pannello lo dice: il numero nello YAML e il disegno non devono
     sembrare due versioni della stessa cosa. */
  function blockSlotNote(idx) {
    const it = rawEnv[idx];
    if (interpIsFixed || !PGEEnv.isCompactBlock(it) || typeof it[3] !== "string") return null;
    const first = rawEnv.findIndex((x) => PGEEnv.isCompactBlock(x) && typeof x[3] === "string");
    if (isDictForm || first !== idx) {
      if (PGEEnv.canonicalInterp(it[3]) === drawInterp) return null;
      return `lo slot interp scritto nel blocco (${it[3]}) il motore lo ignora — ` +
             (isDictForm ? "nel dict vale il type" : "nella lista vale solo quello del primo blocco che lo dichiara") +
             `: questo blocco suona ${blockInterpOf(it)}`;
    }
    if (rawEnv.length > 1)
      return `lo slot interp del blocco (${it[3]}) e' l'interp globale dell'envelope: il motore lo applica anche fuori dal blocco, ` +
             "a ogni segmento senza interp propria";
    return null;
  }
  function blockInterpOf(it) { return PGEEnv.blockInterp(it, drawInterp); }

  /* ============ path strings ============
     La curva e' PGEEnv.envPath (envelope-loops.js): i comandi M / L / C nel
     dominio (tempo, valore), segmento per segmento come il motore costruisce
     l'envelope — ogni segmento col tipo del punto da cui parte (il suo tag, o
     il globale), la cubica con le tangenti di Fritsch-Carlson calcolate su
     TUTTI i punti espansi, due punti a tangenti zero (lo smoothstep, #190).
     Qui si portano in pixel e basta. Prima la curva si costruiva qui, un pezzo
     per gruppo di breakpoint e uno per ciclo, ognuno con le tangenti dei suoi
     soli punti e un raccordo dritto in mezzo: la cubica di due punti usciva
     una retta, e ai confini fra gruppo e blocco la curva disegnata non era
     quella suonata. Il valore sotto il cursore (valueAtTime) legge la stessa
     funzione, quindi disegno e cursore non possono piu' divergere. */
  // bp[2] (optional string) overrides the group-level interp for the segment starting at bp
  function segInterp(bp, fallback) {
    return (Array.isArray(bp) && typeof bp[2] === "string") ? bp[2] : (fallback || "linear");
  }

  function buildEnvelopeD() {
    const cmds = PGEEnv.envPath(exp);
    if (!cmds.length) return { lineD: "", firstX: 0, lastX: 0 };
    const P = (t, v) => `${xOf(t).toFixed(2)} ${yOf(v).toFixed(2)}`;
    const d = cmds.map((c) =>
      c.op === "M" ? `M ${P(c.t, c.v)}` :
      c.op === "C" ? ` C ${P(c.c1[0], c.c1[1])} ${P(c.c2[0], c.c2[1])} ${P(c.t, c.v)}` :
      ` L ${P(c.t, c.v)}`).join("");
    return { lineD: d, firstX: xOf(cmds[0].t), lastX: xOf(cmds[cmds.length - 1].t) };
  }
  const { lineD, firstX, lastX } = buildEnvelopeD();
  const segHitPaths = buildSegmentHitPaths();

  // Returns fat-transparent hit paths per segment: standalone BP pairs + loop cycle segments + post-loop connections.
  function buildSegmentHitPaths() {
    const segs = [];

    // 1. Standalone BP→BP segments (skip pairs with a compact block between them)
    const bpIdxs = rawEnv.map((it, i) => PGEEnv.isBreakpoint(it) ? i : -1).filter((i) => i >= 0);
    for (let k = 0; k < bpIdxs.length - 1; k++) {
      const iA = bpIdxs[k], iB = bpIdxs[k + 1];
      let hasBlock = false;
      for (let j = iA + 1; j < iB; j++) {
        if (PGEEnv.isCompactBlock(rawEnv[j])) { hasBlock = true; break; }
      }
      if (hasBlock) continue;
      const a = rawEnv[iA], b = rawEnv[iB];
      segs.push({
        kind: "bp",
        d: `M ${xOf(a[0]).toFixed(2)} ${yOf(a[1]).toFixed(2)} L ${xOf(b[0]).toFixed(2)} ${yOf(b[1]).toFixed(2)}`,
        bpOrigIdx: iA,
        curInterp: segInterp(a, drawInterp),
        midX: (xOf(a[0]) + xOf(b[0])) / 2,
        midY: (yOf(a[1]) + yOf(b[1])) / 2,
        rx: xOf(a[0]), rw: xOf(b[0]) - xOf(a[0]),
      });
    }

    // 2. Loop cycle segments (first cycle only) + post-loop connecting segment
    for (let bi = 0; bi < rawEnv.length; bi++) {
      const item = rawEnv[bi];
      if (!PGEEnv.isCompactBlock(item)) continue;
      const block = exp.blocks.find((b) => b.originalIdx === bi);
      if (!block || !block.cycles.length) continue;
      const pattern = item[0];
      // Un punto del pattern senza tag segue il globale (#191).
      const blockInterp = drawInterp;

      // hit paths on first cycle (one per pattern segment)
      const c0 = block.cycles[0];
      for (let pi = 0; pi < c0.points.length - 1; pi++) {
        const a = c0.points[pi], b2 = c0.points[pi + 1];
        const curInterp = pattern[pi] && pattern[pi].length >= 3 ? pattern[pi][2] : blockInterp;
        segs.push({
          kind: "loop",
          blockOrigIdx: bi,
          patIdx: pi,
          d: `M ${xOf(a[0]).toFixed(2)} ${yOf(a[1]).toFixed(2)} L ${xOf(b2[0]).toFixed(2)} ${yOf(b2[1]).toFixed(2)}`,
          curInterp,
          midX: (xOf(a[0]) + xOf(b2[0])) / 2,
          midY: (yOf(a[1]) + yOf(b2[1])) / 2,
          rx: xOf(a[0]), rw: xOf(b2[0]) - xOf(a[0]),
        });
      }

      // post-loop: last cycle's last point → first BP after this block
      const lastCycle = block.cycles[block.cycles.length - 1];
      const lastPt = lastCycle.points[lastCycle.points.length - 1];
      let nextBPItem = null;
      for (let j = bi + 1; j < rawEnv.length; j++) {
        if (PGEEnv.isBreakpoint(rawEnv[j])) { nextBPItem = rawEnv[j]; break; }
      }
      if (nextBPItem && lastPt) {
        const lastPatIdx = pattern.length - 1;
        const curInterp = pattern[lastPatIdx] && pattern[lastPatIdx].length >= 3
          ? pattern[lastPatIdx][2] : blockInterp;
        segs.push({
          kind: "loop",
          blockOrigIdx: bi,
          patIdx: lastPatIdx,
          d: `M ${xOf(lastPt[0]).toFixed(2)} ${yOf(lastPt[1]).toFixed(2)} L ${xOf(nextBPItem[0]).toFixed(2)} ${yOf(nextBPItem[1]).toFixed(2)}`,
          curInterp,
          midX: (xOf(lastPt[0]) + xOf(nextBPItem[0])) / 2,
          midY: (yOf(lastPt[1]) + yOf(nextBPItem[1])) / 2,
          rx: xOf(lastPt[0]), rw: xOf(nextBPItem[0]) - xOf(lastPt[0]),
        });
      }
    }

    return segs;
  }

  const baseY = (PAD_T + innerH).toFixed(2);
  const fillD = lineD && exp.points.length >= 2 ?
    `${lineD} L ${lastX.toFixed(2)} ${baseY} L ${firstX.toFixed(2)} ${baseY} Z` :
    "";

  /* ============ value at playhead ============
     PGEEnv.envValueAt: lo stesso envelope di envPath, quindi il numero sotto
     il cursore e' un punto della curva disegnata — e, segmento per segmento,
     quello che `Envelope.evaluate` suona (tests/parity/
     test-envelope-eval-parity.js). Prima era una seconda copia delle
     tangenti, con lo stesso errore della prima sulla cubica di due punti. */
  function valueAtTime(t) {
    const x = (t - stream.onset) / Math.max(1e-9, stream.duration);
    return PGEEnv.envValueAt(exp, x);
  }
  const inStream = playhead != null && playhead >= stream.onset && playhead <= stream.onset + stream.duration;
  const liveVal = inStream ? valueAtTime(playhead) : null;
  const playheadX = inStream ? xOf((playhead - stream.onset) / Math.max(1e-9, stream.duration)) : null;

  /* ============ stable indexes ============ */
  // flat indexes of standard breakpoints (for drag/dbl-click)
  const bpIndices = rawEnv.map((it, i) => PGEEnv.isBreakpoint(it) ? i : -1).filter((i) => i >= 0);

  const hasLoop = exp.blocks.length > 0;
  /* L'interp globale c'e' anche con un loop (#191). Con piu' macrozone la
     #108 l'aveva nascosto — ogni zona ha il suo selettore — ma allora con un
     loop il globale non sopravviveva al commit (wrapEnv scriveva la lista
     piatta), e il motore ne aveva comunque uno: lo slot 3 del primo blocco
     che lo dichiara, che l'editor non mostrava. Adesso e' il tipo di ogni
     segmento che non ne dichiara uno — le zone e i blocchi senza interp
     propria, i raccordi fra i cicli, le uscite dalle zone — e le zone e i
     blocchi lo sovrascrivono coi loro tag. Cambiarlo lo scrive dove il motore
     lo legge (setGlobalInterp, wrapEnv). Resta nascosto dove non e' una
     scelta: read_direction, che il motore impone a step. */
  const showGlobalInterp = !interpIsFixed;

  return (
    <div className="pge-envedit" data-screen-label="04 Envelope Editor" ref={rootRef}>
      {/* ============ TOP HEADER ============ */}
      <header className="ee-head">
        <Icon name="sliders" size={12} />
        <span className="ee-title">Envelopes</span>
        <span className="ee-streamtag" style={{ borderColor: stream.color, color: stream.color }}>{stream.id}</span>
        <span className="ee-sub mono">{stream.sample}</span>
        <span className="ee-time-mode mono">normalized · x ∈ [0,1]{isNormalized ? "" : " · maps to clip onset → end"}</span>
        <span style={{ flex: 1 }} />
        <button className="ee-undo" onClick={handleCopyEnv}
                title={`Copia envelope: ${env.key} (${stream.id})`}>
          <Icon name="copy" size={12} />
        </button>
        <button className="ee-undo" onClick={handlePasteEnv}
                disabled={!envClipboard}
                title={envClipboard
                  ? `Incolla da: ${envClipboard.sourceParam} (${envClipboard.sourceStreamId})`
                  : "Nessun envelope copiato"}>
          <Icon name="clipboard" size={12} />
        </button>
        {showGlobalInterp ?
        <label className="ee-loop-fld" title="interp globale: vale per ogni segmento che non ne dichiara uno (zone e loop senza interp propria, raccordi fra i cicli)">
            <span className="ee-loop-lbl">interp</span>
            <select className="ee-loop-select mono" value={globalInterp}
              onChange={(e) => commitWithInterp(PGEEnv.setGlobalInterp(rawEnv, e.target.value), e.target.value)}>
              {_INTERP_TYPES.map((o) => <option key={o.val} value={o.val}>{o.label}</option>)}
            </select>
          </label> :
        null}
        {hasLoop ?
        <span className="ee-loop-count mono" title="loop blocks in this envelope">
            <span className="ee-loop-sym">↻</span> {exp.blocks.length} loop{exp.blocks.length > 1 ? "s" : ""} · {exp.cycles.length} cyc
          </span> :
        null}
        <button className="ee-add-loop" onClick={addLoop} title="add a loop block (compact format)">
          <span className="ee-loop-sym">↻</span> add loop
        </button>
        {liveVal != null ?
        <span className="ee-live">
            <span className="ee-live-dot" />
            <span className="mono" style={{ color: "var(--accent)" }}>{fmtY(liveVal, env)}{env.unit}</span>
            <span className="mono" style={{ color: "var(--fg-3)" }}>@ {playhead.toFixed(2)}s</span>
          </span> :
        null}
        <span className="ee-hint mono">dbl-click ▸ add bp · in a loop ▸ add pattern pt · drag ▸ move · shift+click segmento ▸ interp · click zona bp ▸ interp di zona · drag zone bar ▸ riordina blocchi · click ▸ select · ⌫ ▸ delete · ⌘Z ▸ undo</span>
      </header>

      {shapeErr ?
      <div className="ee-shape-err mono">
          {env.yaml}: {shapeErrorHint(shapeErr)} — il motore rifiuta lo stream.
        </div> :
      null}

      {/* ============ optional: selected loop / bp-zone control panel ============ */}
      {selectedBlockObj ?
      <LoopBlockPanel block={selectedBlockObj} color={stream.color}
      interpTypes={interpTypes}
      interp={blockInterpOf(selectedBlockObj.raw)}
      slotNote={blockSlotNote(selectedBlock)}
      onSetInterp={(v) => setLoopInterp(selectedBlock, v)}
      onUpdate={(newRaw) => updateBlock(selectedBlock, newRaw)}
      onDelete={deleteSelectedLoop}
      onDeleteBlocked={wouldEmptyEnv(rawEnv.filter((_, i) => i !== selectedBlock))} /> :
      selZoneObj ?
      <BPZonePanel zone={selZoneObj} color={stream.color}
      interp={zoneEffInterp(selZoneObj) || defaultInterp}
      interpTypes={interpTypes}
      onSetInterp={(v) => setZoneInterp(selZoneObj, v)} /> :
      null}

      {/* ============ ROW: side column + canvas ============ */}
      <div className="ee-row">
        <div className="ee-side" style={{ width: headW }}>
          <div className="ee-side-head">
            <EnvParamSelect envelopes={envelopes} value={env.key} onChange={setSelectedKey} compact />
          </div>
          {/* editable x,y of the selected standalone breakpoint */}
          {selectedBP != null && rawEnv[selectedBP] && PGEEnv.isBreakpoint(rawEnv[selectedBP]) ? (() => {
            const p = rawEnv[selectedBP];
            const bpNum = bpIndices.indexOf(selectedBP) + 1;
            return (
              <div className="ee-side-bp">
                <div className="ee-side-bp-title mono">bp {bpNum > 0 ? bpNum : ""}</div>
                <div className="ee-side-bp-row">
                  <span className="ee-side-bp-lbl mono">x</span>
                  <NumberField value={+p[0].toFixed(3)} width={68}
                    onChange={(v) => setBPCoord("x", v)} />
                </div>
                <div className="ee-side-bp-row">
                  <span className="ee-side-bp-lbl mono">y</span>
                  <NumberField value={+p[1].toFixed(yPrec)} unit={env.unit} width={68} accent
                    onChange={(v) => setBPCoord("y", v)} />
                </div>
                <div className="ee-side-bp-sec mono">{(stream.onset + p[0] * stream.duration).toFixed(2)}s</div>
              </div>);
          })() : null}
          <div className="ee-side-yaxis">
            {yTicks.map((yt) =>
            <div key={yt.v.toFixed(6)} className="ee-side-ylbl mono" style={{ top: yt.y }}>
                {fmtY(yt.v, env)}
              </div>
            )}
          </div>
        </div>

        <div className="ee-body" ref={bodyRef}>
          <div className="ee-canvas" style={{ height: "100%" }}>
            <svg ref={svgRef} className="ee-layer" width="100%" height={H}
            onDoubleClick={onCanvasDblClick}
            onClick={(e) => {if (e.target === e.currentTarget) {setSelectedBlock(null);setSelectedBP(null);setSelectedPattern(null);setSelectedZone(null);}}}
            onMouseDown={() => { if (ctxMenu) setCtxMenu(null); }}>

              {/* vertical x grid */}
              <g className="ee-grid">
                {ticks.map((t) =>
                <line key={"v" + t.s} x1={t.x} x2={t.x} y1={PAD_T - 4} y2={H} className={t.major ? "v major" : "v"} />
                )}
                {yTicks.map((yt) =>
                <line key={"h" + yt.v.toFixed(6)} x1={0} x2={totalW} y1={yt.y} y2={yt.y} className="h" />
                )}
              </g>

              {/* envelope domain frame */}
              <line x1={streamX0} x2={streamX0} y1={PAD_T} y2={PAD_T + innerH}
              stroke={stream.color} strokeWidth="1" strokeDasharray="2,3" opacity="0.55" />
              <line x1={streamX1} x2={streamX1} y1={PAD_T} y2={PAD_T + innerH}
              stroke={stream.color} strokeWidth="1" strokeDasharray="2,3" opacity="0.55" />

              {/* ============ LOOP BAND ============ */}
              <g className="ee-loop-band">
                {/* band base */}
                <rect x={PAD_L} y={8} width={innerW} height={LOOP_BAND_H}
                className="ee-loop-band-bg" />
                {/* per-block region */}
                {exp.blocks.map((b) => {
                  const x0 = xOf(b.start);
                  const x1 = xOf(b.end);
                  const sel = selectedBlock === b.originalIdx;
                  const hov = hoverBlock === b.originalIdx;
                  return (
                    <g key={"b" + b.originalIdx}>
                      <rect x={x0} y={8} width={x1 - x0} height={LOOP_BAND_H}
                      className={"ee-loop-region" + (sel ? " sel" : "") + (hov ? " hov" : "")}
                      onMouseEnter={() => setHoverBlock(b.originalIdx)}
                      onMouseLeave={() => setHoverBlock(null)}
                      onClick={(e) => {e.stopPropagation();setSelectedBlock(b.originalIdx);setSelectedBP(null);setSelectedPattern(null);setSelectedZone(null);}} />
                      {/* cycle dividers */}
                      {b.cycles.slice(1).map((c, ci) =>
                      <line key={"d" + ci} x1={xOf(c.start)} x2={xOf(c.start)}
                      y1={8} y2={H - PAD_B - 2}
                      className="ee-cycle-divider"
                      strokeDasharray="2,2" />
                      )}
                      {/* badge text */}
                      <text x={x0 + 6} y={8 + LOOP_BAND_H / 2 + 3}
                      className="ee-loop-badge mono" pointerEvents="none">
                        ↻ ×{b.nReps} · {b.interp} · {distType(b.dist)}
                      </text>
                      {/* end-time drag handle */}
                      <rect x={x1 - 3} y={8} width={6} height={LOOP_BAND_H}
                      className="ee-loop-end-handle"
                      onPointerDown={(e) => startLoopEndDrag(e, b.originalIdx)} />
                    </g>);

                })}
              </g>

              {/* ============ MACRO ZONES BAR ============
                   Each contiguous run of standalone BPs, each loop block, and
                   any trailing empty space, is shown as a colored band. Drag
                   the handle between two adjacent zones to rescale them
                   horizontally — items inside are remapped proportionally. */}
              <g className="ee-zone-bar">
                <rect x={PAD_L} y={8 + LOOP_BAND_H + 2} width={innerW} height={12}
                  className="ee-zone-bar-bg" />
                {macroZones.map((z, zi) => {
                  const x0 = xOf(z.start);
                  const x1 = xOf(z.end);
                  if (x1 - x0 < 0.5) return null;
                  const w = x1 - x0;
                  const isZoneReorder = dragging && dragging.kind === "zone-reorder";
                  const isFrom = isZoneReorder && dragging.fromIdx === zi;
                  const isTo = isZoneReorder && dragging.toIdx === zi && dragging.toIdx !== dragging.fromIdx;
                  const isSel = selZoneObj != null && selectedZone === zi;
                  const cls = "ee-zone ee-zone-" + z.kind +
                    (isFrom ? " ee-zone-drag-from" : "") +
                    (isTo ? " ee-zone-drag-to" : "") +
                    (isSel ? " ee-zone-sel" : "");
                  // le zone bps mostrano l'interp di macrozona (BP group #64)
                  const zInterp = z.kind === "bps" ? zoneEffInterp(z) : null;
                  const label =
                    z.kind === "bps" ? (z.indices.length + " bp" + (z.indices.length > 1 ? "s" : "") +
                      (zInterp && w >= 92 ? " · " + zInterp : "")) :
                    z.kind === "loop" ? "↻ loop" :
                    "free";
                  const showLabel = w >= 38;
                  return (
                    <g key={"z" + zi}>
                      <rect x={x0} y={8 + LOOP_BAND_H + 2} width={w} height={12}
                        className={cls}
                        style={z.kind !== "empty" ? { cursor: isFrom ? "grabbing" : "grab" } : {}}
                        onPointerDown={z.kind !== "empty" ? (ev) => startZoneDrag(ev, zi) : undefined} />
                      {showLabel ?
                      <text x={x0 + w / 2} y={8 + LOOP_BAND_H + 2 + 8}
                        textAnchor="middle" className="ee-zone-label mono"
                        pointerEvents="none">{label}</text> :
                      null}
                    </g>);
                })}
                {/* drag handles between adjacent zones (skip after last) */}
                {macroZones.slice(0, -1).map((z, zi) => {
                  const next = macroZones[zi + 1];
                  const x = xOf(z.end);
                  const y = 8 + LOOP_BAND_H + 2;
                  return (
                    <g key={"zh" + zi}>
                      <line x1={x} x2={x} y1={y} y2={y + 12}
                        className="ee-zone-handle-line"
                        pointerEvents="none" />
                      <rect x={x - 4} y={y - 1} width={8} height={14}
                        className="ee-zone-handle"
                        onPointerDown={(ev) => startZoneBoundaryDrag(ev, z, next)} />
                    </g>);
                })}
                {/* live boundary line while dragging — extends down across the curve */}
                {dragging && dragging.kind === "zone-boundary" ?
                <line x1={xOf(dragging.at)} x2={xOf(dragging.at)}
                  y1={8 + LOOP_BAND_H + 2} y2={H - PAD_B}
                  className="ee-zone-drag-guide" pointerEvents="none" /> :
                null}
              </g>

              {/* ============ CURVE ============ */}
              {fillD ? <path className="ee-fill" d={fillD} /> : null}
              {lineD ? <path className="ee-line" d={lineD} /> : null}

              {/* ============ SEGMENT HIT TARGETS (shift+click → interp menu) ============ */}
              {/* Rendered before pattern points so pattern circles sit on top in z-order
                  and receive pointer events first. */}
              {segHitPaths.map((seg, k) => (
                <rect key={"seg-hit-" + k}
                  x={seg.rx} y={PAD_T} width={seg.rw} height={innerH}
                  fill="transparent"
                  pointerEvents="all"
                  style={{ cursor: shiftHeld && hoverSeg === k ? "context-menu" : "default" }}
                  onMouseEnter={() => setHoverSeg(k)}
                  onMouseLeave={() => setHoverSeg(null)}
                  onClick={(e) => openSegCtxMenu(e, seg)} />
              ))}

              {/* ============ EXPANDED PATTERN POINTS (loops) ============ */}
              {exp.blocks.map((b) =>
              <g key={"pp" + b.originalIdx}>
                  {/* Pattern points render only on the FIRST cycle.
                      Subsequent cycles are visual replicas of the same pattern;
                      drawing ghost dots on them clutters the boundary between
                      cycles (especially when pattern[0].y ≠ pattern[last].y,
                      where a real discontinuity makes the ghost overlap with
                      the previous cycle's last dot in confusing ways).
                      The curve path already shows each cycle's full shape. */}
                  {b.cycles[0].points.map((p, pi) => {
                  const isSelected = selectedPattern != null && selectedPattern.blockIdx === b.originalIdx && selectedPattern.patIdx === pi;
                  const cx = xOf(p[0]),cy = yOf(p[1]);
                  const r = isSelected ? 4 : 2.5;
                  const cls = "ee-pat-pt first" + (isSelected ? " sel" : "");
                  return (
                    <g key={"0-" + pi}>
                          <circle className="ee-pat-handle" cx={cx} cy={cy} r="9" fill="transparent"
                      data-block={b.originalIdx} data-pat={pi}
                      onPointerDown={(e) => startPatternDrag(e, b.originalIdx, pi)}
                      style={{ cursor: "grab" }} />
                          <circle className={cls} cx={cx} cy={cy} r={r} pointerEvents="none" />
                        </g>);

                })}
                </g>
              )}

              {/* ============ STANDARD BREAKPOINTS ============ */}
              {bpIndices.map((origIdx) => {
                const p = rawEnv[origIdx];
                return (
                  <g key={"bp" + origIdx}>
                    <circle cx={xOf(p[0])} cy={yOf(p[1])} r="9"
                    fill="transparent"
                    onPointerDown={(e) => startBPDrag(e, origIdx)}
                    onMouseEnter={() => setHoverBP(origIdx)}
                    onMouseLeave={() => setHoverBP(null)}
                    style={{ cursor: "grab" }} />
                    <circle className={"ee-bp" + (
                    dragging && dragging.kind === "bp" && dragging.idx === origIdx ? " on" : "") + (
                    selectedBP === origIdx ? " sel" : "") + (
                    hoverBP === origIdx ? " hov" : "")}
                    data-idx={origIdx}
                    cx={xOf(p[0])} cy={yOf(p[1])} r="4"
                    pointerEvents="none" />
                  </g>);

              })}

              {/* clip endpoint labels */}
              <text x={streamX0 + 4} y={H - 4} fontFamily="JetBrains Mono" fontSize="9" fill={stream.color}>0 · {stream.onset.toFixed(2)}s</text>
              <text x={streamX1 - 4} y={H - 4} textAnchor="end" fontFamily="JetBrains Mono" fontSize="9" fill={stream.color}>1 · {(stream.onset + stream.duration).toFixed(2)}s</text>

              {/* x tick labels */}
              {ticks.filter((t) => t.major && t.s !== 0 && t.s !== 1).map((t) =>
              <text key={"tl" + t.s} x={t.x + 3} y={H - 4} fontFamily="JetBrains Mono" fontSize="9" fill="#404652">{fmtTimeTick(t.s)}</text>
              )}

              {/* playhead */}
              {playheadX != null ?
              <line x1={playheadX} x2={playheadX} y1={PAD_T} y2={H}
              stroke="#FF8C42" strokeWidth="1" opacity="0.55" pointerEvents="none" /> :
              null}
              {liveVal != null && playheadX != null ?
              <circle cx={playheadX} cy={yOf(liveVal)} r="3"
              fill="#FF8C42" stroke="#0E0F11" strokeWidth="1" pointerEvents="none" /> :
              null}
            </svg>

            {/* ============ SEGMENT INTERPOLATION CONTEXT MENU ============ */}
            {ctxMenu && (
              <div className="ee-seg-ctx-menu"
                style={{ left: ctxMenu.x, top: ctxMenu.y,
                  transform: [ctxMenu.flipX ? "translateX(-100%)" : "", ctxMenu.flipY ? "translateY(-100%)" : ""].filter(Boolean).join(" ") || undefined }}
                onMouseLeave={() => setCtxMenu(null)}>
                {[
                  { val: "linear", label: "linear",
                    icon: <polyline points="2,14 26,4" stroke="currentColor" strokeWidth="1.5" fill="none"/> },
                  { val: "cubic",  label: "cubic",
                    icon: <path d="M2,14 C8,14 20,4 26,4" stroke="currentColor" strokeWidth="1.5" fill="none"/> },
                  { val: "step",   label: "step",
                    icon: <polyline points="2,14 26,14 26,4" stroke="currentColor" strokeWidth="1.5" fill="none"/> },
                // Su un dominio discreto resta il solo 'step': gli altri due
                // non sono curve peggiori, sono errori di parse (PGE #207).
                ].filter(({ val }) => !interpIsFixed || val === defaultInterp)
                 .map(({ val, label, icon }) => (
                  <button key={val}
                    className={"ee-seg-ctx-btn" + (val === ctxMenu.curInterp ? " active" : "")}
                    onMouseDown={(e) => { e.stopPropagation(); applySegInterp(val); }}>
                    <svg width="28" height="18" viewBox="0 0 28 18">{icon}</svg>
                    <span>{label}</span>
                  </button>
                ))}
              </div>
            )}

            {/* BP tooltip — hover only */}
            {hoverBP != null && rawEnv[hoverBP] && PGEEnv.isBreakpoint(rawEnv[hoverBP]) && dragging == null ? (() => {
              const p = rawEnv[hoverBP];
              return (
                <div className="ee-bp-tip" style={{ left: xOf(p[0]), top: yOf(p[1]) }}>
                  <span className="mono" style={{ color: "var(--accent)" }}>{fmtY(p[1], env)}{env.unit}</span>
                  <span className="mono" style={{ color: "var(--fg-3)" }}> · x={p[0].toFixed(3)}</span>
                  <span className="mono" style={{ color: "var(--fg-4)" }}> · {(stream.onset + p[0] * stream.duration).toFixed(2)}s</span>
                </div>);

            })() : null}

            {/* Drag readout — fixed bottom-left of canvas, while dragging */}
            {(() => {
              if (!dragging) return null;
              let val = null, xNorm = null, label = "";
              if (dragging.kind === "bp" && rawEnv[dragging.idx] && PGEEnv.isBreakpoint(rawEnv[dragging.idx])) {
                const p = rawEnv[dragging.idx];
                val = p[1]; xNorm = p[0]; label = "bp";
              } else if (dragging.kind === "pat") {
                const block = blockByOrig.get(dragging.blockOrigIdx);
                if (block) {
                  const pt = block.pattern[dragging.patIdx];
                  val = pt[1]; xNorm = pt[0] / 100; label = `pattern ${dragging.patIdx + 1}/${block.pattern.length}`;
                }
              } else if (dragging.kind === "end") {
                const block = blockByOrig.get(dragging.blockOrigIdx);
                if (block) {
                  xNorm = block.end;
                  label = "loop end";
                }
              }
              if (val == null && xNorm == null) return null;
              return (
                <div className="ee-drag-readout">
                  {val != null ?
                    <span className="mono" style={{ color: "var(--accent)" }}>{fmtY(val, env)}{env.unit}</span> :
                    null}
                  {xNorm != null ?
                    <span className="mono" style={{ color: "var(--fg-3)" }}> · x={xNorm.toFixed(3)}</span> :
                    null}
                  {xNorm != null ?
                    <span className="mono" style={{ color: "var(--fg-4)" }}> · {(stream.onset + xNorm * stream.duration).toFixed(2)}s</span> :
                    null}
                  <span className="mono ee-drag-readout-label">{label}</span>
                </div>);
            })()}
          </div>
        </div>
      </div>
    </div>);

}

window.PGE = window.PGE || {};
window.PGE.EnvelopeEditor = EnvelopeEditor;