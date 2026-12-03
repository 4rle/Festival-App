"use strict";
const project = "demo-nisui-local";
const authBase = "http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1";
async function json(url, body, token) {
  const r = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(65000),
  });
  const data = await r.json();
  if (data.error)
    throw Object.assign(
      new Error(data.error.message || JSON.stringify(data.error)),
      { code: data.error.status || data.error.message },
    );
  return data;
}
async function signIn(email, password, create = true) {
  try {
    return await json(`${authBase}/accounts:signInWithPassword?key=demo-key`, {
      email,
      password,
      returnSecureToken: true,
    });
  } catch (e) {
    if (!create) throw e;
    return json(`${authBase}/accounts:signUp?key=demo-key`, {
      email,
      password,
      returnSecureToken: true,
    });
  }
}
async function anonymous() {
  return json(`${authBase}/accounts:signUp?key=demo-key`, {
    returnSecureToken: true,
  });
}
async function api(token, action, data = {}) {
  const r = await json(
    `http://127.0.0.1:5001/${project}/us-central1/festivalApi`,
    { data: { ...data, action } },
    token,
  );
  return r.result;
}
async function dbGet(path, token) {
  const r = await fetch(
    `http://127.0.0.1:9000/${path}.json?ns=${project}${token ? "&auth=" + encodeURIComponent(token) : ""}`,
  );
  return { status: r.status, data: await r.json() };
}
module.exports = { signIn, anonymous, api, dbGet };
