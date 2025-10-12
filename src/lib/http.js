const fetch = require('node-fetch');

async function httpGet(url, headers = {}) {
  const res = await fetch(url, { method: 'GET', headers });
  const text = await res.text(); // preservamos el body aunque no sea JSON
  return {
    ok: res.ok,
    status: res.status,
    headers: res.headers,
    bodyText: text,
  };
}

module.exports = {
  httpGet,
};
