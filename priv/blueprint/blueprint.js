// SPDX-License-Identifier: Apache-2.0
//
// Hotspur API docs. Reads the app's OpenAPI document, lists each operation
// with its parameters and schemas, sends real requests from the page, and
// polls the server's list of recent calls. Every value from the document or
// a response is written with textContent, never as HTML.
(() => {
  "use strict";

  const { base, monitor } = document.body.dataset;
  const operations = document.getElementById("operations");
  const toc = document.getElementById("toc");
  const filter = document.getElementById("filter");
  const METHODS = ["get", "head", "post", "put", "patch", "delete", "options", "trace"];
  let schemas = {};

  // `{"$ref": "#/components/schemas/Problem"}` reads as the named schema.
  function resolve(schema) {
    const reference = schema && schema.$ref;
    if (typeof reference !== "string" || !reference.startsWith("#/components/schemas/")) return schema;
    const name = reference.slice("#/components/schemas/".length);
    return schemas[name] ? Object.assign({ title: name }, schemas[name]) : schema;
  }

  // The schema of the first media type a body or response offers.
  function contentOf(holder) {
    const content = holder && holder.content;
    if (!content) return null;
    const [media, entry] = Object.entries(content)[0] || [];
    return entry ? { media, schema: resolve(entry.schema) } : null;
  }

  // el("a", { href: "#x" }, "text", child) builds an element; attributes
  // starting with "on" become listeners, and false or null are skipped.
  function el(tag, attributes = {}, ...children) {
    const node = document.createElement(tag);
    for (const [name, value] of Object.entries(attributes)) {
      if (value === undefined || value === null || value === false) continue;
      if (name === "class") node.className = value;
      else if (name.startsWith("on")) node.addEventListener(name.slice(2), value);
      else node.setAttribute(name, value === true ? "" : value);
    }
    for (const child of children.flat()) {
      if (child === undefined || child === null || child === false) continue;
      node.append(child instanceof Node ? child : String(child));
    }
    return node;
  }

  const badge = (method) => el("span", { class: "method " + method.toLowerCase() }, method.toUpperCase());
  const status = (code) => el("span", { class: "status s" + String(code)[0] }, String(code));
  const section = (title, ...children) => el("section", {}, el("h3", {}, title), ...children);

  // `get /api/books/{id}` becomes the anchor `get-api-books-id`.
  const anchor = (method, path) =>
    method + "-" + (path.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "") || "root");

  function list(doc) {
    const found = [];
    for (const [path, item] of Object.entries(doc.paths || {})) {
      for (const method of METHODS) {
        if (item[method]) found.push({ path, method, operation: item[method], id: anchor(method, path) });
      }
    }
    return found;
  }

  // Schemas -------------------------------------------------------------

  function typeName(schema) {
    schema = resolve(schema);
    if (schema && schema.title) return schema.title;
    if (!schema || !schema.type) return "any";
    // ["string", "null"] reads "string or null"; a date format reads "date".
    const one = (type) => type === "array" ? "array of " + typeName(schema.items)
      : type === "string" && schema.format ? schema.format : type;
    return Array.isArray(schema.type) ? schema.type.map(one).join(" or ") : one(schema.type);
  }

  function limits(schema) {
    const notes = [];
    const characters = (count) => count + (count === 1 ? " character" : " characters");
    if (schema.minLength !== undefined) notes.push("at least " + characters(schema.minLength));
    if (schema.maxLength !== undefined) notes.push("at most " + characters(schema.maxLength));
    if (schema.minimum !== undefined) notes.push("from " + schema.minimum);
    if (schema.maximum !== undefined) notes.push("up to " + schema.maximum);
    if (schema.enum) notes.push("one of " + schema.enum.map((value) => JSON.stringify(value)).join(", "));
    return notes.length ? el("span", { class: "quiet" }, " · " + notes.join(", ")) : null;
  }

  function fields(schema) {
    const required = new Set(schema.required || []);
    return el("ul", { class: "fields" }, Object.entries(schema.properties || {}).map(([name, property]) =>
      el("li", {},
        el("code", {}, name), " ",
        el("span", { class: "type" }, typeName(property)),
        required.has(name) ? el("span", { class: "required" }, "required") : null,
        limits(property),
        nested(property))));
  }

  function nested(schema) {
    schema = resolve(schema);
    if (!schema) return null;
    if (schema.type === "object" && schema.properties) return fields(schema);
    const items = resolve(schema.items);
    if (schema.type === "array" && items && items.type === "object") return fields(items);
    return null;
  }

  function schemaView(schema, media) {
    schema = resolve(schema);
    if (!schema || Object.keys(schema).length === 0) return el("p", { class: "quiet" }, "No body.");
    return el("div", { class: "schema" }, el("span", { class: "type" }, typeName(schema)),
      media && media !== "application/json" ? el("span", { class: "quiet" }, " · " + media) : null,
      nested(schema));
  }

  // A body to start from: the schema's own example, or one built from it.
  function example(schema) {
    schema = resolve(schema);
    if (!schema) return null;
    if (schema.example !== undefined) return schema.example;
    if (schema.enum) return schema.enum[0];
    const type = Array.isArray(schema.type) ? schema.type.find((name) => name !== "null") : schema.type;
    if (type === "string" && schema.format === "date") return new Date().toISOString().slice(0, 10);
    switch (type) {
      case "object":
        return Object.fromEntries(Object.entries(schema.properties || {}).map(([name, property]) => [name, example(property)]));
      case "array": return [example(schema.items)];
      case "integer": case "number": return 1;
      case "boolean": return true;
      case "string": return "text";
      default: return null;
    }
  }

  // Operations ----------------------------------------------------------

  function card(entry) {
    const { operation } = entry;
    const parameters = operation.parameters || [];
    const body = contentOf(operation.requestBody);
    const responses = Object.entries(operation.responses || {});
    const search = (entry.method + " " + entry.path + " " + (operation.summary || "")).toLowerCase();
    const details = el("details", { class: "operation", id: entry.id, "data-search": search },
      el("summary", {}, badge(entry.method), el("code", { class: "path" }, entry.path),
        el("span", { class: "summary" }, operation.summary || ""),
        operation.deprecated ? el("span", { class: "required" }, "Deprecated") : null),
      el("div", { class: "content" },
        parameters.length ? section("Parameters", el("table", { class: "parameters" },
          el("tbody", {}, parameters.map((parameter) => el("tr", {},
            el("td", {}, el("code", {}, parameter.name), parameter.required ? el("span", { class: "required" }, "required") : null),
            el("td", { class: "quiet" }, "in " + parameter.in),
            el("td", {}, el("span", { class: "type" }, typeName(parameter.schema)))))))) : null,
        body ? section("Request body", schemaView(body.schema, body.media)) : null,
        section("Responses", responses.map(([code, response]) => {
          const content = contentOf(response);
          return el("div", { class: "response" + (code[0] === "2" ? "" : " failure") },
            el("p", {}, status(code), " ", response.description || ""),
            content && code[0] === "2" ? schemaView(content.schema, content.media) : null);
        }),
        responses.some(([code]) => code[0] !== "2")
          ? el("p", { class: "quiet" }, "Errors are problem details: ", el("code", {}, "type"), ", ", el("code", {}, "title"), ", ",
            el("code", {}, "status"), ", an optional ", el("code", {}, "detail"), ", and for invalid input an ", el("code", {}, "errors"),
            " list of ", el("code", {}, "pointer"), " and ", el("code", {}, "detail"), ".")
          : null),
        attempt(entry, parameters, body)));
    details.addEventListener("toggle", () => {
      if (details.open) history.replaceState(null, "", "#" + entry.id);
    });
    return details;
  }

  const RESPONSE_LIMIT = 128 * 1024;

  async function responsePreview(response) {
    const media = (response.headers.get("content-type") || "").split(";", 1)[0].toLowerCase();
    const text = media === "" || media.startsWith("text/") || /(?:json|xml|javascript)$/.test(media);
    if (!response.body) return { shown: "", size: 0, truncated: false, text, media };
    if (!text) {
      await response.body.cancel();
      return { shown: "", size: Number(response.headers.get("content-length")) || null, truncated: false, text, media };
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let shown = "";
    let size = 0;
    let truncated = false;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const remaining = RESPONSE_LIMIT - size;
        shown += decoder.decode(value.subarray(0, remaining), { stream: true });
        size += Math.min(value.length, remaining);
        if (value.length > remaining) {
          truncated = true;
          await reader.cancel();
          break;
        }
      }
      shown += decoder.decode();
    } finally {
      reader.releaseLock();
    }
    if (!truncated) {
      try { shown = JSON.stringify(JSON.parse(shown), null, 2); }
      catch (_) { /* Keep non-JSON responses as text. */ }
    }
    return { shown, size, truncated, text, media };
  }

  function responseHeaders(response) {
    const sensitive = /(?:cookie|authorization|password|token|secret|api[-_]?key|credential|session|csrf)/i;
    return el("details", {}, el("summary", {}, "Response headers"),
      el("table", { class: "parameters" }, el("tbody", {},
        [...response.headers].slice(0, 40).map(([name, value]) => el("tr", {},
          el("td", {}, name), el("td", {}, el("code", {}, sensitive.test(name) ? "[filtered]" : value.slice(0, 300))))))));
  }

  // A form that sends the operation to this server and shows the answer.
  function attempt(entry, parameters, body) {
    const inputs = parameters.filter((parameter) => parameter.in === "path" || parameter.in === "query").map((parameter) => ({
      parameter,
      input: el("input", { name: parameter.name, required: parameter.required, autocomplete: "off", spellcheck: "false" })
    }));
    const bearer = (entry.operation.security || []).some((requirement) =>
      Object.hasOwn(requirement, "bearerAuth"));
    const token = bearer ? el("input", { type: "password", required: true,
      autocomplete: "off", spellcheck: "false" }) : null;
    const text = body ? el("textarea", { rows: "6", spellcheck: "false", "aria-label": "JSON body" }) : null;
    if (text) text.value = JSON.stringify(example(body.schema), null, 2);
    const button = el("button", { type: "submit", class: "tool-button" }, "Send request");
    const result = el("div", { class: "result", "aria-live": "polite" });
    const form = el("form", { class: "attempt" },
      el("h3", {}, "Try it"),
      inputs.map(({ parameter, input }) => el("label", {}, el("span", {}, parameter.name, el("small", {}, " " + parameter.in)), input)),
      token ? el("label", {}, el("span", {}, "Bearer token"), token) : null,
      text ? el("label", {}, el("span", {}, "JSON body"), text) : null,
      el("div", { class: "send" }, button, el("code", { class: "quiet" }, entry.method.toUpperCase() + " " + entry.path)),
      result);

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const value = (name) => (inputs.find((item) => item.parameter.name === name) || { input: { value: "" } }).input.value;
      let url = entry.path.replace(/\{([^}]+)\}/g, (_, name) => encodeURIComponent(value(name)));
      const query = new URLSearchParams();
      for (const { parameter, input } of inputs) {
        if (parameter.in === "query" && input.value !== "") query.append(parameter.name, input.value);
      }
      if ([...query].length) url += "?" + query;
      const target = new URL(url, location.href);
      if (target.origin !== location.origin) {
        result.replaceChildren(el("p", { class: "problem" }, "Requests must stay on this server."));
        return;
      }
      const init = { method: entry.method.toUpperCase(), mode: "same-origin", credentials: "same-origin", redirect: "error", headers: { accept: "application/json" } };
      if (init.method === "TRACE") {
        result.replaceChildren(el("p", { class: "problem" }, "Browsers cannot send TRACE requests."));
        return;
      }
      if (text) {
        try {
          JSON.parse(text.value);
        } catch (problem) {
          result.replaceChildren(el("p", { class: "problem" }, "The body is not valid JSON: " + problem.message));
          return;
        }
        init.headers["content-type"] = "application/json";
        init.body = text.value;
      }
      if (token) init.headers.authorization = "Bearer " + token.value.trim();
      button.disabled = true;
      button.textContent = "Sending…";
      const started = performance.now();
      try {
        const response = await fetch(target, init);
        const preview = await responsePreview(response);
        const elapsed = duration(Math.round((performance.now() - started) * 1000));
        const size = preview.size === null ? "" : " · " + (preview.truncated ? "at least " : "") + preview.size + " bytes";
        const id = response.headers.get("x-request-id");
        // Pieces that do not apply are null; the DOM would print them as text.
        result.replaceChildren(...[
          el("p", {}, status(response.status), " ", response.statusText || "",
            el("span", { class: "quiet" }, " · " + elapsed + size + (preview.media ? " · " + preview.media : ""))),
          id && /^req_[0-9a-f]{32}$/i.test(id) ? el("p", {}, el("a", { href: monitor + "#request-" + id }, "Inspect request")) : null,
          responseHeaders(response),
          !preview.text ? el("p", { class: "quiet" }, "Binary response preview omitted.") :
            preview.size === 0 ? el("p", { class: "quiet" }, "No body.") :
              el("pre", {}, el("code", {}, preview.shown)),
          preview.truncated ? el("p", { class: "quiet" }, "Preview limited to 128 KiB.") : null
        ].filter(Boolean));
      } catch (problem) {
        result.replaceChildren(el("p", { class: "problem" }, "The request did not complete: " + problem.message));
      } finally {
        button.disabled = false;
        button.textContent = "Send request";
        refresh();
      }
    });
    return form;
  }

  function open(id) {
    const target = id && document.getElementById(id);
    if (target && target.tagName === "DETAILS") {
      target.open = true;
      target.scrollIntoView({ block: "start" });
    }
  }

  function render(doc) {
    schemas = (doc.components && doc.components.schemas) || {};
    const entries = list(doc);
    if (doc.info && doc.info.version) document.getElementById("version").textContent = doc.info.version;
    if (!entries.length) {
      operations.replaceChildren(el("p", { class: "quiet" },
        "No documented routes yet. Attach a contract to a route with ", el("code", {}, ".documented(...)"), "."));
      return;
    }
    toc.replaceChildren(...entries.map((entry) => el("li", { "data-search": (entry.method + " " + entry.path + " " + (entry.operation.summary || "")).toLowerCase() },
      el("a", { href: "#" + entry.id, onclick: () => open(entry.id) }, badge(entry.method), el("code", {}, entry.path)))));
    operations.replaceChildren(...entries.map(card));
    open(location.hash.slice(1));
  }

  async function load() {
    try {
      const response = await fetch(base + "/openapi.json", { cache: "no-store" });
      if (!response.ok) throw new Error("the server answered " + response.status);
      render(await response.json());
    } catch (problem) {
      operations.replaceChildren(el("p", { class: "problem" }, "Could not read the API description: " + problem.message));
    }
  }

  if (filter) filter.addEventListener("input", () => {
    const wanted = filter.value.trim().toLowerCase();
    for (const node of document.querySelectorAll("[data-search]")) {
      node.hidden = wanted !== "" && !node.dataset.search.includes(wanted);
    }
  });
  window.addEventListener("hashchange", () => open(location.hash.slice(1)));

  // Recent requests -----------------------------------------------------

  const rows = document.getElementById("requests");
  const state = document.getElementById("monitor-state");
  const requestFilter = document.getElementById("request-filter");
  const inspector = document.getElementById("request-inspector");
  const errorDetail = document.getElementById("error-detail");
  const errorSearch = document.getElementById("error-search");
  let timer;
  let recent = [];
  let inspectedId;
  let stream;
  let live = false;
  let loading = false;
  let pending = false;

  function duration(microseconds) {
    if (microseconds < 1000) return microseconds + " µs";
    if (microseconds < 1000000) return (microseconds / 1000).toFixed(2) + " ms";
    return (microseconds / 1000000).toFixed(2) + " s";
  }

  const occurrenceLink = (id) => "#request-" + id;
  const seen = (time) => new Date(time).toLocaleString();
  const resolutionBadge = (resolved) => el("span", {
    class: "resolution " + (resolved ? "resolved" : "unresolved")
  }, resolved ? "Resolved" : "Unresolved");

  function showHistory() {
    const wanted = requestFilter.value;
    if (errorSearch) {
      showErrors(recent.filter((entry) => entry.group_id &&
        (wanted === "all" || entry.resolved === (wanted === "resolved"))));
      return;
    }
    const entries = recent.filter((entry) => wanted === "all" || String(entry.status).startsWith(wanted));
    rows.replaceChildren(...entries.map((entry) => el("tr", { id: "request-" + entry.request_id },
      el("td", {}, badge(entry.method)),
      el("td", {}, el("a", { href: occurrenceLink(entry.request_id) }, el("code", {}, entry.path))),
      el("td", {}, status(entry.status)),
      el("td", { class: "num" }, duration(entry.duration_us)))));
    state.textContent = entries.length
      ? "Newest first. Select a route to inspect the request."
      : recent.length ? "No requests match this filter." : "No requests yet.";
  }

  function showErrors(entries) {
    const grouped = new Map();
    const search = errorSearch.value.trim().toLowerCase();
    for (const entry of entries) {
      if (!(entry.category + " " + entry.method + " " + entry.path).toLowerCase().includes(search)) continue;
      const key = entry.group_id;
      const group = grouped.get(key);
      if (group) group.push(entry);
      else grouped.set(key, [entry]);
    }
    rows.replaceChildren(...[...grouped.values()].map((group) => {
      const current = group[0];
      return el("tr", { id: "request-" + current.request_id },
        el("td", {}, el("a", { class: "error-title", href: location.pathname + "/" + current.group_id }, current.category),
          el("div", { class: "error-route" }, badge(current.method), el("code", {}, current.path))),
        el("td", { class: "quiet" }, seen(current.seen_at)),
        el("td", {}, String(group.length)),
        el("td", {}, resolutionBadge(current.resolved)));
    }));
    state.textContent = grouped.size ? grouped.size + (grouped.size === 1 ? " error group" : " error groups") + " in recent history." : "No matching errors.";
  }

  async function inspectRequest() {
    const fragment = location.hash.slice(1);
    const id = fragment.startsWith("request-") ? fragment.slice(8) : "";
    if (!/^req_[0-9a-f]{32}$/i.test(id)) {
      inspectedId = undefined;
      inspector.hidden = true;
      return;
    }
    if (inspectedId === id) return;
    inspectedId = id;
    inspector.hidden = false;
    inspector.replaceChildren(el("p", { class: "quiet" }, "Loading request…"));
    try {
      const response = await fetch(base + "/requests/" + encodeURIComponent(id), { cache: "no-store" });
      if (!response.ok) throw new Error();
      const entry = await response.json();
      if (inspectedId !== id) return;
      const timeline = el("ol", { class: "timeline" }, entry.timeline.map((event) =>
        el("li", {}, el("span", {}, event.label), el("code", {}, duration(event.elapsed_us)))));
      inspector.replaceChildren(
        el("h3", {}, "Request details"),
        el("p", {}, badge(entry.method), " ", el("code", {}, entry.route), " ", status(entry.status)),
        el("p", { class: "quiet" }, el("code", {}, id)),
        el("p", { class: "quiet" }, entry.content_type || "No content type", " · ", entry.body_bytes + " bytes"),
        el("h4", {}, "Timeline"), timeline);
      inspector.scrollIntoView({ block: "nearest" });
    } catch (_) {
      if (inspectedId === id) inspector.replaceChildren(el("p", { class: "quiet" }, "This request is no longer in history."));
    }
  }

  function incidentSection(title, body) {
    return el("section", { class: "incident-section" }, el("h3", {}, title), body);
  }

  async function showIncident(group, id) {
    const current = group.find((entry) => entry.request_id === id) || group[0];
    const response = await fetch(base + "/requests/" + encodeURIComponent(current.request_id), { cache: "no-store" });
    if (!response.ok) throw new Error("This occurrence is no longer in recent history.");
    const detail = await response.json();

    const picker = el("select", { "aria-label": "Error occurrence", onchange: (event) => {
      const url = new URL(location.href);
      url.searchParams.set("occurrence", event.currentTarget.value);
      location.assign(url);
    } }, group.map((entry) => el("option", {
      value: entry.request_id, selected: entry === current
    }, seen(entry.seen_at) + " · " + entry.request_id.slice(-8))));

    const feedback = el("p", { class: "quiet", role: "status" });
    const action = el("button", { class: "tool-button", type: "button", onclick: async () => {
      action.disabled = true;
      try {
        const next = group[0].resolved ? "unresolved" : "resolved";
        const result = await fetch(location.pathname + "/" + next, {
          method: "POST", headers: { "X-Hotspur-Error-Action": "1" }
        });
        if (!result.ok) throw new Error();
        location.reload();
      } catch (_) {
        feedback.textContent = "Could not update the status. Refresh the page and try again.";
        action.disabled = false;
      }
    } }, group[0].resolved ? "Reopen error" : "Mark as resolved");

    const frames = detail.stack || [];
    const source = detail.source || frames.find((frame) => frame.app && frame.place)?.place;
    const trace = el("div", { class: "incident-panel" });
    if (frames.length) {
      const list = el("ol", { class: "incident-stack" }, frames.map((frame) =>
        el("li", { class: frame.app ? "app-frame" : "dependency-frame" },
          el("code", {}, frame.label), el("span", { class: "quiet" }, frame.place))));
      if (frames.some((frame) => frame.app) && frames.some((frame) => !frame.app)) {
        const toggle = el("input", { type: "checkbox", onchange: (event) => {
          list.classList.toggle("app-only", event.currentTarget.checked);
        } });
        trace.append(el("label", { class: "stack-filter" }, toggle, " Show only app frames"));
      }
      trace.append(list);
    } else {
      trace.append(el("p", { class: "quiet" }, "No stack trace was captured for this response."));
    }
    const context = el("dl", { class: "incident-context" },
      el("dt", {}, "Request"), el("dd", {}, badge(detail.method), " ", el("code", {}, detail.route)),
      el("dt", {}, "HTTP status"), el("dd", {}, status(detail.status)),
      el("dt", {}, "Request ID"), el("dd", {}, el("code", {}, current.request_id)),
      el("dt", {}, "Response"), el("dd", {}, (detail.content_type || "Unknown type") + " · " + detail.body_bytes + " bytes"));
    errorDetail.replaceChildren(
      el("header", { class: "incident-heading" }, el("p", { class: "quiet" }, seen(current.seen_at)),
        el("h2", {}, current.category)),
      el("div", { class: "error-detail-grid" },
        el("div", {},
          incidentSection("Full message", el("pre", { class: "incident-panel" }, detail.message || current.category)),
          source ? incidentSection("Source", el("pre", { class: "incident-panel" }, source)) : null,
          incidentSection("Stack trace", trace),
          incidentSection("Request context", context),
          incidentSection("Timeline", el("ol", { class: "incident-panel timeline" }, detail.timeline.map((event) =>
            el("li", {}, el("span", {}, event.label), el("code", {}, duration(event.elapsed_us))))))),
        el("aside", {},
          incidentSection("Occurrence (" + group.length + " in recent history)", picker),
          incidentSection("Last seen", seen(group[0].seen_at)),
          incidentSection("First seen in history", seen(group[group.length - 1].seen_at)),
          incidentSection("Status", resolutionBadge(group[0].resolved)), action, feedback)));
  }

  async function loadIncident() {
    try {
      const response = await fetch(base + "/requests.json", { cache: "no-store" });
      if (!response.ok) throw new Error("The error history is unavailable.");
      const group = (await response.json()).filter((entry) => entry.group_id === errorDetail.dataset.id && entry.group_id);
      if (!group.length) throw new Error("This error is no longer in recent history.");
      await showIncident(group, new URL(location.href).searchParams.get("occurrence"));
    } catch (error) {
      errorDetail.replaceChildren(el("p", { role: "status" }, error.message));
    }
  }

  async function refresh() {
    if (!rows) return;
    clearTimeout(timer);
    if (loading) {
      pending = true;
      return;
    }
    loading = true;
    try {
      const response = await fetch(base + "/requests.json", { cache: "no-store" });
      if (!response.ok) throw new Error();
      recent = await response.json();
      showHistory();
      if (!errorSearch) inspectRequest();
    } catch (_) {
      state.textContent = "The request history is unavailable.";
    } finally {
      loading = false;
      if (pending) {
        pending = false;
        refresh();
      } else if (!document.hidden && !live) {
        timer = setTimeout(refresh, 2000);
      }
    }
  }

  if (rows) {
    requestFilter.addEventListener("change", showHistory);
    if (errorSearch) errorSearch.addEventListener("input", showHistory);
    if (!errorSearch) window.addEventListener("hashchange", inspectRequest);
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) refresh();
    });
    if (typeof EventSource === "function") {
      stream = new EventSource(base + "/events");
      stream.addEventListener("history", () => {
        live = true;
        if (!document.hidden) refresh();
      });
      stream.onerror = () => {
        if (live) {
          live = false;
          if (!document.hidden) refresh();
        }
      };
    }
    refresh();
  } else if (errorDetail) {
    loadIncident();
  } else if (operations) {
    if (location.hash.startsWith("#request-")) location.replace(monitor + location.hash);
    else load();
  }
})();
