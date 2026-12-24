'use strict';
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const page = (title, text, extra = '') => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(title)}</title>
<style>:root{color-scheme:light dark}body{margin:0;min-height:100vh;display:grid;place-items:center;font:16px/1.55 "Segoe UI Variable","Segoe UI",system-ui,sans-serif;background:light-dark(#f3f7f5,#0e1614);color:light-dark(#14211e,#e6efec)}
main{max-width:30rem;padding:2rem}h1{font-size:1.75rem;line-height:1.2;margin:0 0 .75rem}p{margin:0 0 1rem}a{color:light-dark(#0b7a6f,#5cd0c0)}code{overflow-wrap:anywhere}</style></head><body><main><h1>${esc(title)}</h1>${text}${extra}</main></body></html>`;

module.exports = {
  threat: (host, link) => page('This site is on a scam list',
    `<p><code>${esc(host)}</code> has been reported as a scam. AdSwatter stopped it before it opened.</p><p><a href="javascript:history.back()">Go back</a></p>`,
    `<p><a href="${esc(link)}">Open it anyway</a></p>`),
  ad: (host, link) => page('This is an ad or tracking address',
    `<p>The page you are opening goes through <code>${esc(host)}</code>, which is on a filter list. This is common with ads, pop-ups and shopping links.</p><p><a href="javascript:history.back()">Go back</a></p>`,
    `<p><a href="${esc(link)}">Open it anyway</a></p>`),
  parental: (host) => page('Blocked by parental control', `<p><code>${esc(host)}</code> isn't allowed on this computer.</p>`),
  download: () => page('Download blocked', '<p>Parental control stops programs from being downloaded on this computer.</p>'),
  failed: (host, error) => {
    const cert = /CERT|SELF_SIGNED|UNABLE_TO_VERIFY|ALTNAME/.test(error.code || '');
    return cert
      ? page('This connection is not safe', `<p>The security certificate for <code>${esc(host)}</code> is not valid, so AdSwatter did not connect.</p><p>Someone could be pretending to be this site, or the site has a problem.</p>`, `<p><code>${esc(error.code)}</code></p>`)
      : page("Can't reach this site", `<p><code>${esc(host)}</code> did not answer. Check the address and your internet connection.</p>`, `<p><code>${esc(error.code || error.message)}</code></p>`);
  },
};
