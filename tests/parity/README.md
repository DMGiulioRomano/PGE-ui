# Parità JS ↔ motore

Questa cartella contiene i test che **non** verificano PGE-ui contro se stesso.
Ogni file qui prende un'affermazione che il repo fa sul motore e la chiede al
motore.

## Il problema che chiude

`src/lib/` è pieno di specchi: `timeDistError` replica le distribuzioni
temporali, `magnify-spec.js` replica una grammatica della CLI,
`deviation-probability.js` replica un classificatore, `bounds.js` replica un
registro di clamp, `fingerprintStream` replica la derivata di un hash. Sono
tutti testati — contro se stessi.

Uno specchio può essere internamente perfetto e completamente divergente
dall'originale. Prima di questa cartella:

- `tests/node/test-time-dist.js` fissava le soglie di overflow come costanti
  scritte a mano, con un commento che diceva "verificato eseguendo il motore".
  Qualcuno l'aveva eseguito una volta;
- `tests/node/test-fingerprint.js` non ha mai visto l'hash python;
- `tests/node/test-bounds.js` costruisce un payload sintetico;
- `tests/python/test_render_pipeline.py` scrive un finto
  `parameter_definitions.py` in `tmp_path`: verifica il parser AST, non la
  parità.

Un errore su uno specchio non rompeva niente. Produceva un'anteprima plausibile
e sbagliata, o un avviso su uno YAML che rende. Adesso è CI rossa.

## Com'è fatto

```
engine_oracle.py   processo python: righe JSON su stdin → righe JSON su stdout.
                   Importa dal motore, non ne riscrive la logica.
oracle.js          client node: un processo per suite, domande anche a blocco.
harness.js         runner: dichiara i casi PRIMA di girarli, così quando il
                   motore manca sa dire quanti e quali non hanno girato.
test-*-parity.js   le suite.
```

Due dettagli del protocollo che non si indovinano leggendo il codice:

- **I float non finiti viaggiano etichettati, nei due versi.** `Infinity` e
  `NaN` non sono JSON, quindi `_json_safe` li manda come
  `{"__float__": "Infinity"}` e `oracle.js` li ridecodifica in numeri veri. Da
  #180 vale anche all'andata: `encodeFloat` etichetta gli argomenti e
  `_from_wire` li toglie, perché `JSON.stringify(Infinity)` è `null` e una
  domanda su `end_time: .inf` arrivava al motore come `end_time: None`. La
  prima versione li mandava a `null` "come farebbe `JSON.stringify`": era vero
  e inutile, perché `JSON.stringify` fa lo stesso di qua e il confronto
  diventava `null === null` — indistinguibili, non confrontabili. Chi
  confronta valori dell'oracolo deve
  quindi **non** passare per `JSON.stringify` (vedi `sameValue` in
  `test-magnify-parity.js`).
- **`ctx.note(label, righe)` non è un assert.** Serve agli elenchi che
  documentano senza discriminare (quali coppie cadono nella banda int/float,
  quali corpi il motore rifiuta e la UI lascia passare). Un `assert(label,
  true, elenco)` avrebbe due difetti: l'`extra` si stampa solo sul ramo FAIL,
  quindi l'elenco non comparirebbe mai, e un assert che non può fallire gonfia
  il conteggio con qualcosa che non parla.

Le operazioni dell'oracolo:

| op | risponde con | mirror che verifica |
|---|---|---|
| `fingerprint` | `StreamCacheManager.compute_fingerprint` (con `semantics` opzionale, che rimpiazza la costante per la durata della chiamata, e `renderer`, il backend che sta dentro l'hash accanto ad essa — default `numpy`, come cabla la UI) | `backend.fingerprintStream` |
| `parse_magnify_spec` | i target di `--magnify-at`, o l'errore — da `pge.shared.magnify_spec`, importato, da PGE #246 | `window.PGEMagnifySpec` |
| `classify_deviation_probability` | modo + gate costruito, o l'errore | `window.PGEDeviationProb` |
| `build_time_distribution` | strategia, durate, errori — e l'`hint` dell'errore (`calc_hint`), cioè la riga che il motore stampa sotto «Hint:» a render fallito: `str(exc)` di `ParameterBoundError` non la porta, e senza di lei il patto sulle frasi dell'avviso (#193, sotto) non si può porre | `window.PGEEnv.timeDistError` |
| `build_envelope` | se un `Envelope` vero si costruisce, e il `field` dell'errore — senza chiave passata, la sotto-posizione del builder (`envelope.compact.n_reps`, …). Accetta anche `raw_json`, il corpo come testo JSON: è l'unico modo di chiedere `n_reps: 2.0`, che da node arriva `2` | `window.PGEEnv.envShapeError` |
| `evaluate_envelope` | quanto vale l'`Envelope` vero ai tempi chiesti (`Envelope.evaluate`). Dove `build_envelope` dice *se* il motore costruisce un corpo, questa dice *cosa ne suona*: serve alle riscritture che lasciano il corpo valido e ne cambiano il senso. I due termini di ogni confronto sono risposte del motore, nessun valore atteso è scritto di qua. Con `duration` e `time_mode` il corpo si costruisce come lo costruisce uno stream (`create_scaled_envelope`), l'unica strada che legge `time_unit` | `window.PGEEnv.wrapEnv` (#189, e le chiavi del dict come `time_unit`; con un blocco compatto fra gli item, #191, e il pannello del loop, il selettore globale, il paste e il doppio click nel loop contro il loro intento); `window.PGEEnv.resugarBPGroups` (il BP group sul bordo di un salto e l'ultimo tipo sul punto: un corpus, i gesti contro il loro intento e un confronto a caso, ognuno col resugar di prima come presidio — suite `envelope-wrap`); `PGEEnvUtils.truncateEnvArray` / `sliceEnvArray` (il punto calcolato al taglio, e la lista il cui tipo globale sta in un blocco: suite `envelope-cut`); `window.PGEEnv.envValueAt` ∘ `envExpand` e `envPath` — il cursore e il disegno dell'EnvelopeEditor, cioe' le tangenti della cubica (#190) e il tipo globale che lo slot 3 di un blocco da' alla lista e non al dict (#191): suite `envelope-eval` |
| `parameter_bounds` | i bound, letti importando **o** via AST | `bounds.js` + `PGE_BOUNDS` |
| `resolve_stream_files` | la lista `streams:` del master con le voci `file:` risolte da `pge.engine.stream_files.resolve_stream_files` (PythonGranularEngine#290), su documenti passati come dict: niente disco, la cartella del master e' virtuale. Il modulo importa solo `pge.shared.exceptions` | `PGEYaml.parse` con `imports` (la risoluzione) e `serialize` + `serializeImports` (la riscrittura di master e file), suite `fingerprint` (#183, #184); i documenti veri del laboratorio di `tests/fixtures/lab/`, prima e dopo il giro in PGE-ui, con `fingerprint` accanto: suite `lab-roundtrip` (#188); gli stessi documenti tagliati a meta' come li taglia lo split, master e file come li scriverebbe il salvataggio — la testa nel suo file, la coda in `<nome>-2.yml` col nome del file come id, il resto intatto, la coda da sola uno stream: suite `stream-split` (#187) |
| `filter_solo_mute` | gli `stream_id` che `pge.engine.solo_mute.filter_solo_mute` tiene — importata, da PGE #246 | `PGEBackend.streamsEngineBuilds` (il fallback di `done` in `run()`) |
| `constants` | i registri di nomi e le costanti che i mirror ricopiano interi (`ENVELOPE_COLORS` e `PLOT_ENVELOPE_KEYS` compresi, importati: `envelope_extractor` e' matplotlib-free; `LOOP_UNITS` sia importato da `pge.parameters.loop_unit` (PGE #246) sia dall'AST del bridge, vedi sotto; i backend audio da `pge.api.renderer_types()` e dall'AST del bridge, #150; le chiavi di piazzamento di `file:`, `CHIAVI_DI_PIAZZAMENTO`, #183; `RANGE_UNITS` e `RELATIVE_RANGE_BOUNDS` di PGE #267 sia importati sia dall'AST del bridge, #163) | tutti |

## Come si lancia

```bash
make tests-parity                       # solo la parità
make tests                              # tutto; la parità entra se il motore c'è
make tests-parity ROOT=/path/to/engine  # motore altrove
node tests/parity/test-bounds-parity.js # una suite sola
```

Variabili:

| variabile | effetto |
|---|---|
| `PGE_ENGINE_ROOT` | checkout del motore (default: `../PythonGranularEngine`) |
| `PGE_PARITY_STRICT=1` | un caso saltato diventa un errore |
| `PGE_PARITY_PYTHON` | l'interprete con cui girare l'oracolo |

L'oracolo non ha bisogno del venv del motore: nessuna delle op importa numpy,
soundfile o matplotlib, verificato modulo per modulo. È voluto — in CI il job
node fa il checkout del motore ma non ne costruisce il venv. Se il venv c'è,
`oracle.js` lo preferisce.

Da PGE #246 quella regola non ha più eccezioni. Due op la violavano, con la
stessa forma: `parse_magnify_spec`, perché la grammatica stava in `pge.cli` e
quell'import tira dentro matplotlib, e `filter_solo_mute`, perché la regola era
un metodo di `Generator` e quell'import tira dentro numpy. Lì l'oracolo
estraeva dall'AST del file i soli nodi che gli servivano e li eseguiva: i byte
del motore, quindi la risposta era vera, ma la lettura pinnava **nomi privati**
e la loro posizione nel file — e una rinomina là dentro rendeva rossa la CI di
qui su ogni PR aperta, comprese quelle che non c'entravano (il motore l'ha
registrato in PGE #246).

Il motore ha spostato entrambi in moduli che non importano niente, con nomi
pubblici: `pge.shared.magnify_spec` e `pge.engine.solo_mute`. Le due op
**importano**. Il vecchio ast-slice resta come ripiego sui motori anteriori a
quella issue, e non per prudenza: la CI di qui fa il checkout del **ramo di
default** del motore, e i due merge non avvengono nello stesso istante. Quale
ramo ha risposto lo dice il payload (`magnify_source`), e
`test-magnify-parity.js` pretende che sia uno dei tre noti — mai un quarto
silenzioso.

Si ripiega solo quando il modulo nuovo **non c'è nel checkout**. Uno che c'è e
non si importa è un guasto da dichiarare, con l'errore dell'import: su un
motore con PGE #246 `pge.cli` e `generator.py` leggono dai moduli nuovi, quindi
i rami storici non possono riuscire, e il loro messaggio («la grammatica si è
spostata») mandava a cercare una rinomina dove c'era una dipendenza pesante
scesa nel modulo leggero — proprio la regressione che #246 sorveglia.
`tests/python/test_parity_oracle.py` guida i caricatori su motori finti di ogni
annata.

## Un caso saltato non è un caso passato

Senza motore le suite **saltano rumorosamente**: elencano i casi che non hanno
girato e li contano. Il salto diventa un fallimento quando `PGE_PARITY_STRICT`
è acceso — e basta: il runner non lo decide da sé.

In CI lo passa il workflow, quando il passo di checkout del motore ha riportato
`outcome: success`, esattamente come fa con `PGE_REQUIRE_ENGINE_FIXTURES`. La
decisione sta lì e non qui perché **il runner sa solo se trova i sorgenti**: la
versione precedente usava `CI && engineRoot() !== null`, e quella condizione si
spegneva sul caso che doveva intercettare — un checkout riuscito che non lascia
i sorgenti dove i test li cercano faceva saltare tutte e cinque le suite col job
verde. È la trappola `conclusion`/`outcome` di #132, spostata dal workflow al
runner.

In CI senza motore si salta e basta: il checkout è `continue-on-error` apposta,
perché una PR da un fork non ha il token, e trasformare quella condizione in un
rosso punirebbe PR che non c'entrano.

## Quando una parità fallisce

Ha due letture: **abbiamo sbagliato noi** oppure **il motore è cambiato**. Per
distinguerle, ogni run stampa il commit del motore contro cui ha confrontato, e
lo ripete nel riepilogo. Confrontalo con quello qui sotto.

**Commit del motore contro cui i patti sono verificati:**
`9be719da50c32fff02f98bff1ad879bb5b6031ae`
(«Merge pull request #325 from DMGiulioRomano/fix/324-tetto-n-reps»)

Questa riga **non è più solo una nota**: `test-fingerprint-parity.js` pretende
che lo SHA scritto qui sia un antenato del commit contro cui il run ha davvero
confrontato. Uno SHA con un refuso, o rimasto indietro rispetto a un motore che
nel frattempo ha riscritto la storia, adesso fa parlare qualcuno — prima nessun
test la guardava, e con 41 commit di deriva la risposta a «abbiamo sbagliato noi
o è cambiato il motore?» era sempre la seconda.

La cartella è nata contro `2b4cbf9fdfd49166314aa7113bcc41dcb6106ed8`
(PythonGranularEngine v7.2.0); fra quello e `cce3234` il motore ha portato
`VARIATION_SEMANTICS_VERSION` da 2 a 3 — il primo cambiamento che questi test
hanno intercettato, e la ragione della sezione qui sotto. Fra `cce3234` ed
`e57ccec` (v9.0.2) è entrato `renderer_type` nel fingerprint del motore (`bcc2c84`):
un terzo asse, che la UI ha poi costruito accanto al proprio hash (#151) invece
di infilarlo dentro — e su cui la scelta del backend nel popover (#150) poggia:
la *conoscenza* di chi ha scritto lo stem c'era prima della scelta. Fra
`e57ccec` e `9071a37` è entrata la banda relativa di PGE #267
(`0234b12`, fusa con PGE #268): `RANGE_UNITS` e `RELATIVE_RANGE_BOUNDS`, che la
UI rispecchia da #163 — il primo patto che contro `e57ccec` non si potrebbe
nemmeno porre, perché lì le due costanti non esistono. Fra `9071a37` e il
commit qui sopra sono entrati i guard di forma degli envelope nel builder (PGE
#211, fuso con PGE #287): è il motore contro cui `test-envelope-shape-parity.js`
confronta lo specchio di #180, e da qui quella suite non ha più un ramo per il
motore precedente — su un motore che non ha quel commit è rossa. Fra `0bc8a51`
(il merge di PGE #287) e il commit qui sopra è entrata la guardia sulla **somma**
dei pesi delle distribuzioni temporali (PGE #219, fusa con PGE #293): in
`exponential` e `power` la somma trabocca prima del peso più grande, e lo
specchio di `timeDistError` la guarda da allora. Su un motore senza quel commit
`test-time-dist-parity.js` è rossa — la UI avvisa su coppie che lì rendono
ancora — e la verifica dello SHA qui sopra dice perché. Fra `c120af5` (il
merge di PGE #293) e il commit qui sopra sono entrati i guard col campo prima
del builder (PGE #288, fusa con PGE #299): `envelope.points`, `envelope.type`,
`envelope.compact.interp`, che `envShapeError` rispecchia da #212. Su un motore
senza quel commit quei corpi sono KeyError, TypeError e ValueError nudi, e
`test-envelope-shape-parity.js` è rossa sul campo che manca. Fra `1188dbc` (il
merge di PGE #299) e il commit qui sopra è entrato il tetto di `n_reps` nella
forma compatta (`COMPACT_REPS_MAX`, PGE #324, fusa con PGE #325), che
`envShapeError` rispecchia da #220: su un motore senza quel commit la stessa
suite è rossa sulla costante e sui corpi a 100 001.

Se il commit del run è più recente e la parità è caduta, il sospetto principale
è una modifica del motore: guarda il suo CHANGELOG fra quel commit e quello del
run. Se invece è lo stesso, la modifica è di questo repo.

## Il livello a cui le chiavi escluse si escludono

Il motore filtra `solo`/`mute` con una dict-comprehension su
`stream_dict.items()`: il **solo primo livello**. La UI ora fa lo stesso, e il
primo livello che conta è quello dello **YAML**, non quello dell'oggetto JS —
`serializeStream` splicia `_extra` nel livello del blocco che lo contiene,
quindi `stream._extra.mute` esce come un `mute:` di primo livello (escluso da
entrambi) mentre `grain._extra.mute` esce come `grain: {mute: …}` (hashato da
entrambi). Prima la UI filtrava a ogni profondità, e il secondo caso muoveva
l'hash del motore e non il suo: un render di meno, il verso sbagliato.

Il caso di parità usa un `_extra` **già presente in entrambi i termini**:
comparire e basta muove l'hash per la chiave stessa, quindi un confronto contro
la base non discriminerebbe niente.

## I campi di preservazione del multistate

`statePositions` e `_curveRaw` (#59) sono iniettati al parse per riemettere le
posizioni esplicite e la curva verbatim. Erano esclusi **entrambi** dall'hash
della UI, con la stessa motivazione: «rispecchiano dati gia' codificati negli
stati e nella curva». Vera di uno, falsa dell'altro, e nessuno l'aveva chiesta
al motore — e' il punto 3 della issue #134, quello scritto *da verificare, non
da assumere*.

Il criterio non e' «campo dell'editor», e' **arriva nello YAML**: cio' che ci
arriva lo hasha il motore.

- `statePositions` ci arriva, spliciato dentro `states` (`[[pos, name], …]`),
  e le posizioni sono soglie in value-space: cambiano l'audio. Con
  l'esclusione, modificarle nel tab Raw — l'unica strada che le scrive, nessun
  componente lo fa — lasciava `states` una lista degli stessi nomi: hash del
  motore mosso, hash della UI fermo, pallino verde su uno stem che il motore
  stava per riscrivere diverso. Ora e' hashato. Prezzo: un render di troppo per
  ogni stem multistate gia' reso con posizioni non uniformi — verso sicuro, e
  si spegne da solo al primo giro.
- `_curveRaw` ci arriva pure, ma non puo' muoversi da solo: `parseGrainEnvelope`
  **deriva** `curve` da lui (`rescaleCurveY`, lineare), quindi una deriva troppo
  piccola perche' il 1e-9 di `curveMatchesRaw` la noti — e percio' riemessa
  verbatim, muovendo l'hash del motore — finisce comunque in `curve`, che e'
  hashata. Resta escluso, e la premessa e' un caso di parita' invece che un
  commento: se il parse smettesse di derivare `curve`, il test parla.
  `curveMatchesRaw` e' il rescale ripercorso all'indietro e confrontato in
  profondita': la versione scritta a mano leggeva `e[0]`/`e[1]` come
  coordinate su ogni item, e su un BP group davano `NaN` dalle due parti —
  ogni gruppo «combaciava», e una modifica fatta dentro un gruppo si perdeva
  al salvataggio (coperto in `tests/node/test-bp-groups.js`).

Il criterio, preso alla lettera, e' una domanda per il **serializer**, non una
terza lista di nomi: la stessa chiave, nello stesso posto, a volte esce e a
volte no. `statePositions` arriva nello YAML solo finche' e' allineato a
`states`; rimasto stale dopo un edit strutturale (uno stato aggiunto, la copia
corta) il serializer lo ignora e scrive posizioni uniformi, e due stream che
differiscono solo li' serializzano lo stesso identico YAML. Il motore non puo'
distinguerli: se la UI lo facesse sarebbe giallo su uno stem fresco — verso
sicuro, ma una **seconda** divergenza dalla derivata del motore, e la lista qui
sotto ne ammette una sola. Percio' la regola sta scritta una volta,
`statePositionsReachYaml` in `yaml-bridge.js`, con due chiamanti: il serializer
che emette le posizioni e `canonicalJSON` in `backend.js`, che salta la chiave
esattamente quando il serializer la salterebbe. Il caso di parita' misura
entrambe le meta' contro il motore, e i sabotaggi cadono da tutte e due le
parti: una guardia che non scatta mai rimette #134, una che scatta sempre rende
muto un edit vero.

Vale la pena notare cosa non era bastato: `tests/node/test-fingerprint.js`
fissava l'assunzione sbagliata (`ignores grain.envelope.statePositions`), verde
e sicura di se'. Lo specchio internamente perfetto e divergente dall'originale,
cioe' esattamente cio' che questa cartella esiste per chiudere.

## Le chiavi degli envelope, il gemello dimenticato di /bounds

`ENVELOPE_COLORS` → `engine_introspect` (AST) → `GET /envelope-keys` → il filtro
della popover di render, e in mezzo `server.py` che interseca i nomi richiesti
con quella stessa lettura prima di comporre argv: un nome ignoto fa uscire il
motore con 1, audio compreso.

Stessa forma dei bound, stesso buco: ogni anello aveva il suo test e nessuno
leggeva il file vero (`test_render_pipeline.py` scrive un finto
`envelope_extractor.py` in `tmp_path`, cioe' verifica il parser). Un rename
upstream lasciava tutto verde con `keys: []`, e il filtro spariva dalla popover
in silenzio. Qui non c'e' un fallback statico da controllare, quindi le domande
sono due, e stanno in `test-bounds-parity.js`:

- la lettura AST del bridge da' le stesse chiavi del modulo importato, **nello
  stesso ordine** — l'endpoint restituisce l'ordine del sorgente e la popover
  disegna le caselle in quell'ordine;
- `PLOT_ENVELOPE_KEYS` — l'insieme contro cui `cli.py` valida davvero — e'
  ancora `frozenset(ENVELOPE_COLORS)`. Se il motore restringesse la validazione
  senza toccare il dict, il filtro del bridge diventerebbe piu' largo del
  motore: un nome che passa il filtro e uccide il render.

Una nota sull'asimmetria fra i due lati: l'oracolo importa un solo modulo
(`pge.rendering.envelope_extractor`), mentre `engine_envelope_keys` prova tre
candidati per reggere ogni annata del motore. E' voluta, e va nella direzione
giusta — il bridge deve funzionare ovunque, la parita' deve dire la verita' su
*questo* checkout: su un layout vecchio il caso cade nominando «il motore
dichiara ENVELOPE_COLORS», invece di confrontare due letture di cui una ha
ripiegato.

## Il vocabolario di `loop_unit`, la terza lista scritta per esteso

`LOOP_UNITS` → `engine_introspect.engine_loop_units` (AST) → `loopUnitError` in
`envelope-utils.js` → la riga rossa sotto il selettore dell'Inspector.

Prima di PGE #222 non c'era niente da rispecchiare: la chiave non aveva un
insieme dichiarato, il motore testava `!= 'normalized'` e ogni altra stringa
valeva «assoluto» per esclusione. Ora una grafia fuori lista è
`InvalidFieldValueError`, cioè un render che muore, e l'editor la nomina mentre
si scrive invece di lasciarla scoprire al render.

Il prezzo è una lista di stringhe del motore scritta in questo repo, cioè
esattamente ciò che il CLAUDE.md vieta senza una parità che la tenga onesta: con
il motore davanti i due lati coincidono sempre, e divergerebbero solo dopo un
rename upstream, che nessuna suite node vedrebbe. Le domande, in
`test-bounds-parity.js`:

- la UI ha la stessa lista **nello stesso ordine** — la prima grafia è la
  canonica, ed è quella che il selettore scrive quando si sceglie l'assoluto;
- `LOOP_UNIT_DEFAULT` è quella prima grafia: è ciò che il selettore manda allo
  YAML, quindi una scelta fuori vocabolario sarebbe un render ucciso
  dall'editor stesso;
- `loopUnitError` **usa** la lista — accetta ogni grafia del motore e rifiuta
  quel che il motore non dichiara. Senza, una `LOOP_UNITS` allineata e un
  mirror che la ignora starebbero verdi insieme;
- e l'ereditarietà da `time_mode` è morta davvero: nessun `time_mode` può far
  leggere le coordinate come normalized. È la divergenza che PGE-ui #149 ha
  chiuso — su uno YAML `time_mode: normalized` senza `loop_unit` lo split
  scriveva `0.075` dove il motore legge `0.6` s.

Solo AST, e non per eleganza: il bridge non importa mai il motore — è un
processo Flask nel venv dell'editor, e rispondere a `GET /bounds` eseguendo
codice del motore non è una cosa che fa. Da PGE #246 la costante sta in
`pge/parameters/loop_unit.py`, un modulo che non importa niente, e
l'oracolo la legge in tutti e due i modi: importata, cioè il valore che il
motore usa, e attraverso l'AST del bridge, che resta una lettura **al path**
con candidati storici. La suite pretende che coincidano, come per
`RANGE_UNITS`; su un motore anteriore il modulo manca
(`loop_units_module_absent`) e quella metà è una nota, non un rosso. Prima la costante stava in
`controllers/pointer_controller.py`, che importa `pge.envelopes.envelope` e
quindi numpy: là il vincolo era doppio. I candidati vanno dal più recente al
più vecchio e il vecchio path resta, perché il bridge deve funzionare su ogni
annata di motore.

## L'interp di un blocco, e la cubica di due punti (#190, #191)

Fino a #191 questa tabella aveva una riga per `envelope-wrap`: con un blocco
compatto fra gli item `wrapEnv` scriveva la lista piatta, e la suite pretendeva
che il motore suonasse diverso il dict e la lista scritta. La divergenza c'era
perche' la decisione non era presa: il motore legge l'interp di un blocco per
FORMA — nella lista lo slot 3 del primo blocco che lo dichiara e' il tipo
globale (`extract_interp_type`), nel dict non conta niente — e l'editor lo
disegnava per blocco. Decisa: l'editor lo legge come il motore e scrive l'interp
di UN blocco sui punti del suo pattern, che il motore legge uguale nelle due
forme; con un blocco il dict resta dict. La riga se n'e' andata, e il caso e'
diventato tre asserti di parita' (il dict sopravvive, il pannello del loop e il
selettore globale suonano il loro intento).

`envelope-eval` e' la suite nuova, ed e' la domanda che mancava: non *se* il
motore costruisce un corpo, ne' se una riscrittura lo lascia uguale, ma se il
**disegno** e il **cursore** dell'EnvelopeEditor dicono quello che suona. Prima
avevano una copia a testa delle tangenti della cubica, e sbagliavano allo stesso
modo la cubica di due punti (il motore mette le tangenti a zero, lo smoothstep;
loro una retta) — il caso che la `n == 2` di
`_compute_fritsch_carlson_tangents` dichiara apposta. Il comportamento e' vecchio
quanto lo SHA registrato qui sopra: niente da aggiornare li'.

Il presidio di quella suite non e' un valore atteso ma la lettura di PRIMA,
copiata nel test com'era (l'espansione, il cursore, il disegno a pezzi): sulle
righe marcate deve essere diversa dal motore, o la suite sarebbe verde anche col
difetto rimesso.

## Divergenze dichiarate

La parità non è identità. Alcune differenze sono volute, e ogni suite le
**pretende**: se una sparisce, il test parla, invece di lasciare invecchiare un
commento.

| dove | differenza | perché |
|---|---|---|
| fingerprint | `onset` muove l'hash del motore, non quello della UI | spostare una clip sulla timeline non cambia l'audio dello stem |
| fingerprint | `renderer_type` è nell'hash del motore e **fuori** da quello della UI | come la semantica: è un asse di staleness accanto all'hash (`staleReason` → `"renderer"`, record per stem in `pge-local-renderer`), non un campo dentro. La sonda chiede entrambe le metà — tre backend, tre hash nel motore; le stesse coppie discriminate dall'asse nella UI |
| magnify-spec | SPEC vuoto: valido per la UI, rifiutato dal motore | nella UI "campo vuoto" significa "nessun target", e il flag non parte |
| magnify-spec | `stream=` vuoto: rifiutato dalla UI, accettato dal motore | la UI è più stretta; una lente su nessuno stream è un refuso |
| magnify-spec | cifre decimali Unicode (`t=１４`) | `float()` le accetta, `Number()` no; replicarle vuol dire la tabella `unicodedata.decimal` |
| magnify-spec | i bordi che solo Python striscia (U+00A0, U+2028, U+3000, `\x1c`, `\x85`…) | la UI toglie il solo insieme ASCII, sottoinsieme di `str.isspace()`: la divergenza è garantita nel verso sicuro senza replicare una tabella Unicode. Pretesa da `error()` **e** dal gate: ai bordi esterni dello SPEC è `sendable()` a decidere da solo, e lì il test chiede al motore se lo SPEC grezzo passa. Il verso pericoloso era U+FEFF, che `trim()` toglieva e `strip()` no — chiuso, e i due lati concordano |
| magnify-spec | SPEC vuoto o di soli separatori: non parte affatto | non è `error()` a fermarlo ma `sendable()`, ed è lo stesso gate che usa la UI: al motore arriva il testo che finirebbe in argv |
| envelope-eval | un pattern che comincia con un salto (due punti alla stessa x in testa), senza un tipo per punto: dal secondo ciclo il motore lo suona piatto, l'editor legge la rampa | il builder aggiunge `DISCONTINUITY_OFFSET` al solo primo punto di ogni ciclo dopo il primo, che finisce 1e-6 dopo il secondo; senza tipi per punto il motore fa un segmento solo e lo ordina (`NormalSegment`), e il salto si inverte. Con un tipo su un punto fa un segmento per coppia e suona la rampa in ogni ciclo, come nel primo: e' un'incoerenza del motore — un tipo ridondante cambia il suono — e la lettura dell'editor non la copia. Asserita, con il gemello tipato che concorda |
| envelope-shape | `n_reps: 2.0`: rifiutato dal motore, muto per la UI | per Python è un float, quindi non un compatto; di qua `2.0` e `2` sono lo stesso Number. Verso sicuro, chiesto via `raw_json` |
| time-dist | la banda int/float, larga al più uno | la UI modella la semantica intera di Python, più permissiva: mai un falso positivo. Larga **zero** dove le due soglie cadono sullo stesso intero, quindi il test mette il tetto su ogni sonda e il pavimento sul corpus. In `exponential` la banda non viene dalla lettura intera (con `rate < 1` i pesi sono sempre float) ma da un pareggio: a `rate: 0.5` la somma dei pesi è `2**1024 - 1` e `1024·log10(2)` è esattamente `log10(MAX)`, su cui la disuguaglianza stretta tace. In `power` la somma si stima per difetto (PGE #293): la soglia della UI può solo arrivare dopo quella del motore |
| bounds | `grainDur.min` più basso del registro | il minimo vero è 1 campione (`1/output_sr`), override dinamico invisibile all'AST dei bound — il sample rate arriva però dal motore per la sua strada, vedi sotto |
| bounds | `loop_*` con un tetto statico | nel motore `max_val` è `null`: il tetto vero è la durata del sample. Dichiarato in `ENGINE_PARAM_MAP` (`ceiling: "sample"`) e qui in `MAX_EXCEPTIONS`, e la suite pretende che le due liste coincidano |
| fingerprint | nessuna `VARIATION_SEMANTICS_VERSION` dentro l'hash della UI | i due hash rispondono a domande diverse; la versione è un **secondo asse** di staleness, non un campo dell'hash — vedi sotto |
| fingerprint | il `seed` di testa è nell'hash del motore (da PythonGranularEngine#297, e solo se il documento lo dichiara) e **fuori** da quello della UI | come il backend: l'hash della UI è per stream, il seed è di testa. È un quarto asse accanto all'hash (`staleReason` → `"seed"`, record per stem in `pge-local-seed`) — vedi sotto |
| fingerprint | `1441` e `1441.0`: due seed per il motore, una chiave sola per la UI | in JS sono lo stesso Number. Non arriva al motore: `/render` scrive il documento serializzato, e il serializzatore scrive `1441`. Lo pretende `tests/node/test-semantics-store.js`, che non ha bisogno del motore |

Lo stesso `max_val: null` sui parametri che **non** sono in quell'elenco non è
una divergenza: è `density` da PGE #272 (#170), e li' la UI non ha tetto, né
nel merge né nel fallback statico (`Infinity`). La suite lo chiede nel verso
che prima non si guardava — un fallback statico che *rifiuta* ciò che il
motore accetta — e quei parametri li deriva dal registro invece di elencarli,
così il prossimo senza tetto entra da solo sotto la stessa domanda.

## La semantica del motore, e perché non è più un numero scritto qui

`VARIATION_SEMANTICS_VERSION` (motore, `stream_cache_manager.py`) dice **come**
il motore legge lo YAML. Entra nel suo fingerprint, quindi un bump marca dirty
ogni stem di ogni progetto anche a YAML fermo.

La prima versione di questa cartella lo trascriveva a mano in
`test-fingerprint-parity.js` (`const ATTESA = 2`), come canarino: al bump la
suite diventava rossa e qualcuno decideva. È successo — il motore è passato a 3
in `cf386e6` (PGE #222) — e la decisione presa non è stata «aggiorna il numero»:

- l'hash della UI **non** contiene la versione, e continua a non contenerla: le
  due domande restano distinte («l'utente ha modificato lo YAML» contro «il
  motore deve rifare lo stem»);
- ma il **pallino** risponde alla seconda, e a un bump mostrava verde su stem
  che il motore avrebbe rifatto diversi. Quindi la versione è diventata un
  secondo asse di staleness accanto all'hash: `staleReason` in
  `render-status.js`, registrata per stream insieme ai fingerprint
  (`loadSemantics` in `backend.js`), letta dal motore via
  `GET /semantics-version` → `engine_introspect.engine_semantics_version`;
- e con la UI che legge il numero da sola, trascriverlo qui non serviva più: era
  una costante del motore ricopiata in questo repo, cioè lo stesso specchio
  che questa cartella esiste per chiudere. (Ne restava **una**, e non era
  innocua: vedi la sezione qui sotto sul sample rate.)

Al posto di `ATTESA`, la suite pretende i due fatti da cui quella decisione
dipende: che il lettore AST del bridge — l'unica strada per cui il numero
raggiunge la UI — legga **lo stesso** numero della costante importata, e che
quel numero sia davvero dentro l'hash del motore (chiesto rifacendo il conto con
la costante cambiata, e verificando che il patch non resti attaccato).

Regola che governa i due lati, e che vale la pena non perdere: **i due ignoti
non sono lo stesso ignoto**, e la differenza è se il giallo si possa poi
spegnere. *Motore* ignoto (bridge irraggiungibile, motore senza la costante) non
pretende niente: `_persistSem` scrive solo quando il numero si sa, quindi quel
giallo sarebbe **ineliminabile**. Uno *stem* senza versione registrata, con
motore noto, è invece stale — è ogni stem scritto prima che l'asse esistesse,
cioè uno stem scritto da un motore di cui non sappiamo la lettura. La regola non
ha bisogno del numero: dirlo qui rimetterebbe in questo repo la costante che
`ATTESA` ci aveva già messo una volta. Quel giallo si spegne da solo al primo
giro, anche a vuoto, perché il motore emette `stream-done` anche per gli stream
che salta (`cached: true`).

## Il seed di testa, e la capacità che lo regge (#207)

Ogni RNG del motore è `(seed, rng_group o stream_id, componente)`, e dalla
PythonGranularEngine#297 il seed sta nel fingerprint del motore — solo quando
il documento ne dichiara uno: senza, il payload è quello di prima e nessuno
stem si invalida. La UI lo giudica con un quarto asse accanto all'hash, per la
ragione del backend.

Quell'asse ha un pezzo che gli altri non hanno: uno `stream-done` con
`cached: true` conferma il seed dello stem solo se il fingerprint del motore il
seed lo vede. Il motore lo dichiara in `FINGERPRINT_AXES`, una tupla letterale
che il bridge legge per AST (`engine_introspect.engine_fingerprint_axes`,
`GET /fingerprint-axes`), e la UI la usa in `seedVouched`. Una capacità
dichiarata e falsa farebbe scrivere il record su stem che il motore ha saltato
col seed di prima — il pallino verde dell'issue — quindi la sonda in
`test-fingerprint-parity.js` pretende due cose:

- che il lettore AST e la costante importata dicano lo stesso elenco, o
  `null` tutti e due su un motore senza la costante;
- dove `seed` è dichiarato, che il seed muova davvero l'hash del motore, e che
  l'asse della UI — con le chiavi di `seedKey`, dove `1441` e `"1441"` sono un
  seed solo come per la derivazione — discrimini esattamente le coppie che
  l'hash discrimina, `null` (nessun seed) compreso.

Sul motore che la capacità non ce l'ha la sonda lo **annota** e si ferma,
invece di saltare: è un motore legittimo, il ramo di default fino al merge
della #297, e lì la regola della UI è tenere fermo il record dei `cached`.

## Il sample rate, l'ultima costante ricopiata (e la peggiore)

Chiusa la versione di semantica ne restava **una**, e il fatto che nessuno la
guardasse è esattamente ciò che la rendeva pericolosa: `OUTPUT_SR = 48000` in
`src/lib/yaml-bridge.js`, cioè `DEFAULT_OUTPUT_SR` di
`pge/shared/constants.py`. Il commento accanto diceva «una sola copia: se il
motore la muove, si muove qui» — una promessa che nessun test pretendeva.

Ha **due** lettori, e il secondo è quello che conta:

- `grainDur.min = 1/sr`: il minimo di `grain_duration` è 1 campione (PGE #158),
  l'override dinamico della tabella qui sopra;
- `grainUnitFactor` (`envelope-utils.js`): `1/sr` è il fattore di
  `grain.duration_unit: samples`, e `convertGrainDurationUnit` con quel fattore
  **riscrive** `duration`/`duration_range` nello YAML. Un sample rate sbagliato
  non stringe una manopola: scrive durate sbagliate su disco.

E il verso è quello brutto. Con il motore a 44100 e la UI ferma a 48000,
`1/48000 < 1/44100`: la UI ammette un grano **più corto di un campione vero** —
la stessa forma del difetto `durationRange` che questa cartella ha trovato al
primo giro, e altrettanto invisibile, perché niente lo interrogava.

Ora il numero arriva dal motore per la stessa strada dei bound: `GET /bounds`
porta `output_sr` (`engine_introspect.engine_output_sr`, lettura AST, cache
invalidata sull'mtime come la versione di semantica), e
`window.PGEBounds.apply` lo installa su `window.PGE_OUTPUT_SR` prima che
qualcuno lo legga. Il letterale in `yaml-bridge.js` resta il **fallback
statico**, come `window.PGE_BOUNDS`: vale su `file://` e col bridge giù.

`test-bounds-parity.js` pretende i tre anelli — la costante importata, la
lettura AST del bridge, e il letterale statico, che qui deve essere **uguale**
al numero del motore e non solo «non più largo». La disuguaglianza non ha un
verso sicuro: un `sr` statico più alto dà un min più piccolo (permissivo, il
verso brutto) e insieme una conversione `samples` troppo corta, che è sbagliata
e basta.

Una nota sul pavimento: era scritto `Math.min(base.min, 1/sr)`, ed è stato
sostituito da `1/sr`. I due coincidono finché il min dichiarato dal motore sta
sopra un campione (oggi 0.002 s = 96 campioni a 48 kHz), ma il vincolo ha un
verso solo — sotto un campione non c'è niente da rendere — e con il payload che
porta il solo `output_sr` il `Math.min` teneva il pavimento derivato dal sample
rate **vecchio**, cioè faceva rientrare il difetto dalla porta di servizio.

## Le frasi dell'errore, la costante che non sembrava una costante

Le costanti ricopiate dal motore si riconoscono: sono numeri, liste di nomi,
vocabolari. Due ne sono sfuggite per anni perché sono **prosa** — due pezzi
dell'hint di `ParameterBoundError` che il pannello degli inviluppi ripete
all'autore prima che il render fallisca:

- *perché* il blocco è rifiutato (`TIME_DIST_OVERFLOW_WHY` in
  `src/lib/envelope-loops.js`), e
- *cosa fare* (`TIME_DIST_OVERFLOW_FIX`, cioè `_RIMEDI_OVERFLOW` del motore).

L'avviso dell'editor e l'errore del render sono lo stesso guasto detto due
volte, e servono a un lettore solo: se le due frasi divergono, chi legge la
prima e poi la seconda cerca due problemi dove ce n'è uno.

È andata esattamente così. L'editor diceva «non sta in un float e il motore
rifiuta il blocco», che era l'hint del motore parola per parola. Con PGE #219
(fusa con #293) la guardia sulla somma ha cominciato a prendere anche le somme
`nan` — un parametro `.nan`/`.inf`, che nessun bound rifiuta — e quella frase
è diventata **falsa di metà dei casi**, perché un `nan` in un float ci sta
benissimo: il motore dice ora ciò che ha misurato, «il risultato non è un
numero finito». Qui nessun test guardava la prosa, quindi l'editor è rimasto
indietro in silenzio (PGE-ui #193, punto 3). Il resto di quella issue —
la regola della somma nello specchio e la banda tornata larga uno — era
già stato chiuso dalla parità, che aveva visto le soglie muoversi; le due
frasi no, perché nessuna parità le chiedeva.

Il patto è in `test-time-dist-parity.js`, su tre coppie — una per parametro,
perché il rimedio dipende dal parametro e non dalla distribuzione (PGE #216) —
e chiede tre cose: che la UI classifichi davvero quella coppia come
`overflow` (su un `kind` diverso il pannello mostrerebbe un'altra stringa, e
il patto sarebbe posto su quella sbagliata), che l'hint vero contenga le due
frasi della UI, e — il pavimento — che **non** contenga più «non sta in un
float». L'inclusione da sola è vera anche di un ago troppo generico; quel
pavimento è l'unica parte che si accorge di un motore che riscrive la frase
senza cambiare le soglie, che è precisamente il caso di #193.

Il confronto scioglie accenti e apostrofi: il motore scrive l'italiano senza
accenti nei suoi sorgenti («non e' un numero finito»), l'interfaccia con. Si
confrontano le parole, non la grafia.

L'altra metà del presidio non ha bisogno del motore e sta in
`tests/node/test-time-dist.js`: che il pannello **legga** le due costanti
invece di trascriverle. È necessaria perché la parità legge la costante, non la
JSX — una seconda copia della frase dentro il messaggio passerebbe la parità
senza che nessuno la veda, ed è la forma in cui il difetto si è presentato la
prima volta. La finestra di quel source guard è delimitata dai rami che la
circondano e non da un numero di caratteri: `codeOf` svuota i commenti
lasciando gli spazi, e con uno slice fisso conteneva solo spazi — cioè non
accusava niente, e i due assert in negativo passavano per cecità.

## Aggiungere un caso

1. Se serve una domanda nuova al motore, aggiungi un'`op` in
   `engine_oracle.py`. **Importa dal motore, non riscrivere la sua logica**: una
   copia sarebbe un terzo specchio da tenere allineato, cioè il problema che
   questa cartella chiude.
2. Aggiungi il caso alla suite pertinente (o creane una: il file deve chiamarsi
   `test-*.js` per essere raccolto da `make tests-parity`).
3. Se la parità non regge ed è voluto, mettila nella tabella qui sopra **e**
   falla pretendere dal test.
