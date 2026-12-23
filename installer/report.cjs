// Build an offline, searchable report from the actual assertions.
const fs = require('node:fs')
const data = JSON.parse(fs.readFileSync('target/ui-qa/full.json', 'utf8'))
if (data.length !== 11008) throw Error('Eseguire prima la suite completa')
const version = fs
  .readFileSync('crates/aegis-desktop/Cargo.toml', 'utf8')
  .match(/^version\s*=\s*"([^"]+)"/m)[1]
const ok = data.filter((x) => x.passed).length
const esc = (s) =>
  String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
const groups = [...new Set(data.map((x) => x.group))]
const html = `<!doctype html><html lang="it"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Verifiche · AegisBrowser ${esc(version)}</title>
<style>
:root{color-scheme:light dark;--paper:#fff;--line:#dedfe3;--dim:#5b606b;--pass:#126341;--error:#ae2b1f}
@media(prefers-color-scheme:dark){:root{--paper:#1c1d21;--line:#383a41;--dim:#b3b6bf;--pass:#76dbac;--error:#ff998b}}
*{box-sizing:border-box}body{font:15px/1.5 "Segoe UI",sans-serif;background:var(--paper);max-width:1020px;margin:0 auto;padding:36px 24px}
h1{font-size:clamp(24px,4vw,36px);font-weight:600;letter-spacing:-.03em;margin:8px 0}
p,small,footer{color:var(--dim);max-width:78ch}section{display:flex;flex-wrap:wrap;gap:12px;align-items:center;padding:16px 0;background:var(--paper);position:sticky;top:0;border-bottom:1px solid var(--line)}
input,select{min-width:0;font:inherit;background:var(--paper);border:1px solid var(--line);border-radius:7px;padding:8px 10px}
input{flex:1;min-width:150px}output{font-variant-numeric:tabular-nums;font-size:14px}details{border-bottom:1px solid var(--line)}
summary{display:grid;grid-template-columns:38px 170px 1fr 80px;gap:12px;cursor:pointer;padding:11px 0;font-size:14px;align-items:baseline;overflow-wrap:anywhere}
summary:hover span{text-decoration:underline}summary i{font-style:normal;color:var(--dim);font-variant-numeric:tabular-nums}
summary small{font-size:13px}b{font-weight:600;color:var(--pass);text-align:right}b.bad{color:var(--error)}
pre{white-space:pre-wrap;overflow-wrap:anywhere;padding:10px 0;margin:0;font:13px/1.5 Consolas,monospace}
footer{padding-top:18px;font-size:13px}
@media(max-width:680px){summary{grid-template-columns:32px 1fr 72px;gap:5px}summary span{grid-row:2;grid-column:2/4}section{position:static}body{padding:18px 14px}select{max-width:100%}}
@media print{section{display:none}details{break-inside:avoid}body{padding:0}}
</style>
<body><header><strong>AegisBrowser ${esc(version)}</strong>
<h1>${ok.toLocaleString('it-IT')} verifiche superate su ${data.length.toLocaleString('it-IT')}</h1>
<p>La suite prova l’interfaccia in Chrome con un profilo temporaneo. Simula le risposte dell’app dove servono e intercetta i comandi diretti a Windows. Nessuna ricerca viene inviata ai siti.</p>
<p>Le prove sono parametrizzate. Ogni riga corrisponde a un caso o a una misura. Le 1.024 prove sugli stili usano i CSS inclusi, con 16 combinazioni su 8 strutture HTML, in tema chiaro e scuro. Le prove in rete si svolgono a parte.</p>
<small>Seleziona una riga per vedere i dati rilevati. Le prove con WebView2 e il setup sono separate dal conteggio.</small></header>
<section><input type="search" aria-label="Cerca verifica" placeholder="Cerca per numero o descrizione">
<select aria-label="Gruppo"><option value="">Tutti i gruppi</option>${groups.map((g) => '<option value="' + esc(g) + '">' + esc(g) + ' (' + data.filter((r) => r.group === g).length + ')</option>').join('')}</select>
<output aria-live="polite">${data.length} risultati</output></section>
<main></main><nav><button id="prev">Precedente</button> <span id="page"></span> <button id="next">Successiva</button></nav>
<style>nav{display:flex;align-items:center;justify-content:center;gap:12px;margin:20px auto}button{background:var(--paper);border:1px solid var(--line);padding:7px 10px;border-radius:6px;cursor:pointer}button:disabled{cursor:default}summary{grid-template-columns:48px 170px 1fr 80px}@media(max-width:680px){summary{grid-template-columns:44px 1fr 72px}}</style>
<footer>Per ripetere la suite esegui <code>node installer/verify.cjs</code>, <code>node installer/full.cjs</code> e <code>node installer/report.cjs</code> dalla cartella del progetto.</footer>
<script>
const input=document.querySelector('input'),group=document.querySelector('select')
const rows=${JSON.stringify(data).replaceAll('<', '\\u003c')}
let selected=rows, offset=0
const prev=document.querySelector('#prev'),next=document.querySelector('#next')
function add(parent,tag,value){
 const node=document.createElement(tag)
 if(value!==undefined)node.textContent=value
 parent.append(node)
 return node
}
function show(){
 const main=document.querySelector('main')
 main.replaceChildren()
 for(const row of selected.slice(offset,offset+100)){
 const entry=add(main,'details')
 const title=add(entry,'summary')
 add(title,'i',row.id);add(title,'small',row.group);add(title,'span',row.name)
 add(title,'b',row.passed?'Superata':'Fallita').classList.toggle('bad',!row.passed)
 add(entry,'pre',JSON.stringify(JSON.parse(row.detail),null,2))
 }
 prev.disabled=offset===0
 next.disabled=offset+100>=selected.length
 document.querySelector('#page').textContent=selected.length?(offset+1)+'–'+Math.min(selected.length,offset+100):'Nessuna verifica'
}
prev.onclick=()=>{offset-=100;show();document.querySelector('section').scrollIntoView()}
next.onclick=()=>{offset+=100;show();document.querySelector('section').scrollIntoView()}
function filter(){
 const term=input.value.trim().toLowerCase()
 selected=rows.filter(r=>(!group.value||group.value===r.group)&&[r.id,r.name,r.group,r.passed?'superata':'fallita'].join(' ').toLowerCase().includes(term))
 const n=selected.length
 offset=0
 show()
 document.querySelector('output').textContent=n+(n===1?' risultato':' risultati')
}
input.oninput=group.onchange=filter
filter()
</script></body></html>`
fs.writeFileSync('Verifiche.html', html)
console.log({ ok, total: data.length, groups })
