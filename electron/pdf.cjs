// 원고를 책 모양 PDF로 내보낸다. Markdown → HTML(markdown-it) → 숨은 창 → printToPDF.
const { BrowserWindow, app } = require('electron')
const fs = require('node:fs'), path = require('node:path'), os = require('node:os')
const { pathToFileURL } = require('node:url')

// 판형: [가로mm, 세로mm, 본문 pt, 안쪽·바깥 여백mm, 위·아래 여백mm]
const SIZES = {
  singuk: { label: '신국판 (152×225mm)', w: 152, h: 225, pt: 10.2, mx: 20, my: 22 },
  a5: { label: 'A5 (148×210mm)', w: 148, h: 210, pt: 10, mx: 18, my: 20 },
  b5: { label: 'B5 (182×257mm)', w: 182, h: 257, pt: 11, mx: 24, my: 25 },
  a4: { label: 'A4 (210×297mm)', w: 210, h: 297, pt: 12, mx: 26, my: 26 },
  letter: { label: 'Letter (8.5×11in)', w: 215.9, h: 279.4, pt: 12, mx: 26, my: 25 },
  a3: { label: 'A3 (297×420mm)', w: 297, h: 420, pt: 15, mx: 36, my: 36 },
}
const FONTS = {
  'noto-serif': ["'Noto Serif KR', serif", 'noto-serif-kr'], gowun: ["'Gowun Batang', serif", 'gowun-batang'],
  nanum: ["'Nanum Myeongjo', serif", 'nanum-myeongjo'], 'noto-sans': ["'Noto Sans KR', sans-serif", 'noto-sans-kr'], system: ["'AppleMyungjo', serif", null],
}
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
const OPEN = /^<!--\s*sw:(draft|moved)\s+(\S+)(?:\s+from="([^"]*)")?\s*-->\s*$/gm
const CLOSE = /^<!--\s*\/sw:(draft|moved)\s*-->\s*$/gm

// 검토 목록(종이로 검토): 카드마다 번호를 붙이고, 본문의 같은 자리에 같은 번호를 찍는다
function mark(src, review) {
  const L = src.split('\n'), special = s => /^\s*(\||!\[|<!--|```|---\s*$|\*\s*\*\s*\*)/.test(s)
  const pre = new Map(), suf = new Map(), add = (m, i, tag) => m.set(i, (m.get(i) || '') + tag)
  for (const c of review) {
    if (!c.line || c.line < 1 || c.line > L.length) continue
    let i = c.line - 1; const tag = `⟦${c.n}⟧`
    if (!L[i].trim() || special(L[i])) { while (i > 0 && L[i - 1].trim() && special(L[i - 1])) i--; add(pre, i, tag) }   // 표·그림·빈 줄: 그 덩어리 앞에 따로
    else add(suf, i, ' ' + tag)
  }
  return L.map((s, i) => (pre.has(i) ? `\n${pre.get(i)}\n\n` : '') + s + (suf.get(i) || '')).join('\n')
}
function reviewHtml(review) {
  const card = c => `<div class="rc${c.need ? ' need' : ''}"><div class="rh"><span class="rv">${c.n}</span><b>${esc(c.tag)}</b>${c.need ? '<i>꼭 확인</i>' : ''}<span>${esc(c.where || '원고 전체')}</span></div>
<div class="rt">${esc(c.title)}</div>${c.before ? `<div class="rb"><s>${esc(c.before)}</s></div>` : ''}${c.after ? `<div class="ra">→ ${esc(c.after)}</div>` : ''}${c.body ? `<div class="rd">${esc(c.body)}</div>` : ''}${c.ask ? `<div class="rq">${esc(c.ask)}</div>` : ''}
${c.opts && c.opts.length ? `<div class="ro">${c.opts.map(o => `<span>${c.chosen === o ? '☑' : '☐'} ${esc(o)}</span>`).join('')}</div>` : ''}${c.text ? `<div class="rw">${esc(c.text)}</div>` : c.write ? '<div class="rl"></div><div class="rl"></div>' : ''}</div>`
  return `<section class="review"><h1>검토 목록 (${review.length}건)</h1>
<p class="rintro">번호는 본문에 찍힌 <span class="rv">번호</span>와 같습니다. 고르실 것에 ✓ 표시를 하시고, 적으실 것은 빈 줄에 적어 주세요. 표시하신 내용은 나중에 앱에서 같은 번호의 항목에 옮겨 넣으시면 됩니다.</p>${review.map(card).join('\n')}</section>`
}

function toHtml(dir, { size, font, marks, review, title, author, label }) {
  const S = SIZES[size] || SIZES.a4, F = FONTS[font] || FONTS['noto-serif']
  let src = fs.readFileSync(path.join(dir, 'manuscript.md'), 'utf8')
  if (review && review.length) src = mark(src, review)
  if (marks) {
    src = src.replace(OPEN, (_m, t, _id, from) => `\n<div class="box ${t}"><div class="boxh"><b>${t === 'draft' ? '편집 초안' : '옮겨 옴'}</b> ${t === 'draft' ? '저자 확인 전까지 확정하지 않습니다' : esc(from ? from + '에서 옮겼습니다' : '')}</div>\n`)
    src = src.replace(CLOSE, '\n<div class="boxf">▲ 여기까지</div></div>\n')
  } else src = src.replace(OPEN, '').replace(CLOSE, '')
  const md = require('markdown-it')({ html: true, typographer: false }).use(require('markdown-it-footnote'))
  let body = md.render(src)
  body = body.replace(/<img src="([^"]+)"/g, (m, u) => {                       // 그림은 파일째 넣는다
    const rel = decodeURIComponent(u).includes('_attachments/') ? '_attachments/' + decodeURIComponent(u).split('_attachments/')[1] : decodeURIComponent(u)
    const p = path.resolve(dir, rel); if (!p.startsWith(path.resolve(dir) + path.sep) || !fs.existsSync(p)) return m
    const mime = { '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' }[path.extname(p).toLowerCase()] || 'application/octet-stream'
    return `<img src="data:${mime};base64,${fs.readFileSync(p).toString('base64')}"`
  })
  body = body.replace(/<h2>(\s*제\s*\d+\s*장)/g, '<h2 class="chap">$1').replace(/<p><em>((?:그림|표)[^<]*)<\/em><\/p>/g, '<p class="cap">$1</p>')
    .replace(/<p>(<img [^>]+>)<\/p>/g, '<figure>$1</figure>').replace(/<table>/g, '<div class="tw"><table>').replace(/<\/table>/g, '</table></div>')
    .replace('<hr class="footnotes-sep">', '<h1 class="fnh">각주</h1>').replace(/⟦(\d+)⟧/g, '<span class="rv">$1</span>')
  const fontCss = F[1] ? [400, 700].map(w => `<link rel="stylesheet" href="${pathToFileURL(path.join(__dirname, '..', 'node_modules', '@fontsource', F[1], w + '.css'))}">`).join('') : ''
  const css = `
@page{size:${S.w}mm ${S.h}mm;margin:${S.my}mm ${S.mx}mm ${S.my + 4}mm}
*{box-sizing:border-box}html{-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{margin:0;font-family:${F[0]};font-size:${S.pt}pt;line-height:1.85;color:#111;word-break:keep-all;overflow-wrap:break-word}
.cover{break-after:page;display:flex;flex-direction:column;justify-content:center;min-height:${S.h - S.my * 2 - 10}mm}
.cover small{font-size:.8em;letter-spacing:.12em;color:#555}.cover h1{font-size:2.3em;line-height:1.35;margin:.5em 0 .4em;break-before:auto;border:0;padding:0}.cover p{font-size:1.15em;text-indent:0}
h1{font-size:1.75em;line-height:1.4;margin:0 0 1.4em;break-before:page;text-wrap:balance}
h2{font-size:1.4em;line-height:1.45;margin:2em 0 1em;break-after:avoid;text-wrap:balance}h2.chap{break-before:page;margin-top:0;font-size:1.6em;padding-top:12%}
h3{font-size:1.15em;line-height:1.5;margin:1.9em 0 .7em;break-after:avoid}h4,h5,h6{font-size:1em;margin:1.4em 0 .5em;break-after:avoid}
p{margin:0 0 .75em;text-align:justify;orphans:2;widows:2}
blockquote{margin:1em 0 1em 1em;padding-left:1em;border-left:2px solid #999}
hr{border:0;text-align:center;margin:1.4em 0}hr::after{content:"* * *";color:#777}
ul,ol{padding-left:1.4em}li{margin-bottom:.2em}
.tw{margin:1em 0 1.3em}table{border-collapse:collapse;width:100%;font-family:'Noto Sans KR','Apple SD Gothic Neo',sans-serif;font-size:.78em;line-height:1.5}
th,td{border:.5pt solid #777;padding:.35em .55em;vertical-align:top;text-align:left}th{background:#eee}tr{break-inside:avoid}
figure{margin:1.2em 0 .3em;text-align:center;break-inside:avoid}figure img{max-width:100%;max-height:${Math.round(S.h * 0.5)}mm}
.cap{text-align:center;font-family:'Noto Sans KR','Apple SD Gothic Neo',sans-serif;font-size:.8em;color:#444;margin-bottom:1.5em}
sup.footnote-ref{font-size:.65em;line-height:0}a{color:inherit;text-decoration:none}
.footnotes{font-size:.8em;line-height:1.6}.footnotes p{text-align:left;margin-bottom:.3em}.footnote-backref{display:none}
.box{margin:1.2em 0;padding:0 1em .6em;border-radius:2mm}.box.draft{border:3pt double #111}.box.moved{border:1.6pt solid #111}
.boxh{margin:0 -1em 1em;padding:.4em 1em;border-bottom:1pt solid #111;font-family:'Noto Sans KR','Apple SD Gothic Neo',sans-serif;font-size:.78em;background:#eee;break-after:avoid}
.rv{display:inline-block;min-width:1.7em;padding:0 .35em;border-radius:1em;background:#111;color:#fff;font-family:'Noto Sans KR','Apple SD Gothic Neo',sans-serif;font-size:.68em;font-weight:700;line-height:1.7;text-align:center;text-indent:0;vertical-align:.12em}
.review{font-family:'Noto Sans KR','Apple SD Gothic Neo',sans-serif;font-size:.82em;line-height:1.6;break-after:page}.review h1{break-before:auto;font-size:1.6em;margin-bottom:.6em}
.rintro{text-align:left;margin-bottom:1.2em}.rc{border:.8pt solid #555;border-radius:1.5mm;padding:.55em .8em .6em;margin:0 0 .7em;break-inside:avoid}.rc.need{border:1.6pt solid #111}
.rh{display:flex;gap:.6em;align-items:center;margin-bottom:.25em}.rh .rv{font-size:.9em}.rh i{font-style:normal;font-weight:700;border:.8pt solid #111;padding:0 .4em;border-radius:.3em;font-size:.85em}.rh span:last-child{margin-left:auto;color:#444;font-size:.9em;text-align:right}
.rt{font-weight:700}.rb{color:#555}.rd,.rq{margin-top:.2em}.rq{font-weight:700}.ro{display:flex;flex-wrap:wrap;gap:.2em 1.4em;margin-top:.45em;font-size:1.05em}.rw{margin-top:.4em;padding:.3em .5em;background:#eee}.rl{height:2.1em;border-bottom:.6pt solid #888}
.boxf{margin:.5em -1em 0;padding:.3em 1em 0;border-top:.6pt dashed #555;font-family:'Noto Sans KR','Apple SD Gothic Neo',sans-serif;font-size:.74em;font-weight:700;text-align:right}`
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>${esc(title)}</title>${fontCss}<style>${css}</style></head><body>
<section class="cover"><small>${esc(label || '')}</small><h1>${esc(title)}</h1><p>${esc(author || '')}</p></section>${review && review.length ? reviewHtml(review) : ''}${body}</body></html>`
}

async function exportPdf(dir, opts, outPath) {
  const tmp = path.join(os.tmpdir(), `storyweave-print-${Date.now()}.html`)
  fs.writeFileSync(tmp, toHtml(dir, opts))
  const w = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: true } })
  try {
    await w.loadFile(tmp)
    await w.webContents.executeJavaScript('document.fonts.ready.then(() => Promise.all([...document.images].map(i => i.decode().catch(() => 0)))).then(() => 1)')
    const pdf = await w.webContents.printToPDF({ preferCSSPageSize: true, printBackground: true, displayHeaderFooter: true, headerTemplate: '<span></span>',
      footerTemplate: '<div style="width:100%;text-align:center;font-size:8pt;font-family:sans-serif;color:#555"><span class="pageNumber"></span></div>' })
    fs.writeFileSync(outPath, pdf)
  } finally { w.destroy(); fs.rmSync(tmp, { force: true }) }
  return outPath
}
module.exports = { exportPdf, SIZES, docsDir: () => app.getPath('documents') }
