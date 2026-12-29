const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const inline = (s) => esc(s).split(/(`[^`]+`)/).map((p, i) => i % 2
  ? `<code>${p.slice(1, -1)}</code>`
  : p.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/(^|[^\w*])\*([^*\s][^*]*?)\*(?!\w)/g, '$1<em>$2</em>')).join('');

// Everything is escaped before any tag is added, so model output cannot inject HTML.
export function markdown(src) {
  const out = [];
  let list = null, para = [];
  const flush = () => {
    if (para.length) out.push(`<p>${para.map(inline).join('<br>')}</p>`);
    if (list) out.push(`<${list.tag}${list.start > 1 ? ` start="${list.start}"` : ''}>${list.items.map((i) => `<li>${inline(i)}</li>`).join('')}</${list.tag}>`);
    para = []; list = null;
  };
  const lines = src.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    let m;
    if (/^\s*```/.test(l)) {
      flush();
      const code = [];
      while (++i < lines.length && !/^\s*```/.test(lines[i])) code.push(lines[i]);
      out.push(`<pre><code>${esc(code.join('\n'))}</code></pre>`);
    } else if ((m = l.match(/^#{1,6}\s+(.*)/))) { flush(); out.push(`<h3>${inline(m[1])}</h3>`);
    } else if ((m = l.match(/^\s*(?:[-*•]|(\d+)[.)])\s+(.*)/))) {
      const tag = m[1] ? 'ol' : 'ul';
      if (para.length || (list && list.tag !== tag)) flush();
      list ??= { tag, start: +m[1] || 1, items: [] };
      list.items.push(m[2]);
    } else if (!l.trim()) { if (para.length) flush();
    } else { if (list) flush(); para.push(l); }
  }
  flush();
  return out.join('');
}
