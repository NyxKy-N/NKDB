"use strict";
(() => {
  // router.ts
  function createRouter(modules) {
    const runtime = window;
    const exam = false ? __EXAM__ : runtime.NKDB_EDITION === "exam";
    const routes = /* @__PURE__ */ new Map();
    const register = (key, title, scripts2, tool = false) => {
      routes.set(tool ? "tools/" + key : key === "home" ? "" : key, {
        key,
        title,
        nav: tool || key === "home" ? key : "",
        scripts: exam ? scripts2.filter((s) => s !== "er-schema") : scripts2
      });
    };
    register("home", "NKDB \xB7 Database design teaching tools", ["home-alt"]);
    register("about", "About \xB7 NKDB", []);
    register("changelog", "Changelog \xB7 NKDB", ["changelog"]);
    register("er", "designER \xB7 Relational design", false ? ["minimap", "er-schema", "er"] : ["minimap", "board", "er-schema", "er"], true);
    register("noer", "noER \xB7 Document database design", ["minimap", "noer"], true);
    register("ra", "designQT basic \xB7 Relational algebra", ["minimap", "ra"], true);
    register("translater", "translatER \xB7 ER \u2192 relational schema", ["er-schema", "er", "translater"], true);
    for (const [key, label] of Object.entries(modules)) {
      register(key, label() + " \xB7 NKDB", ["er-schema", "recovery", "studio"], true);
    }
    function parseRoute() {
      const raw = location.hash.split("?join=")[0].replace(/^#\/?/, "").replace(/\/+$/, "");
      const path = /^tools\/(sql|normalize|documents|learn|bridge|preferences)$/.test(raw) ? "tools/projects" : /^changelog(?:\/\d+\.\d+\.\d+)?$/.test(raw) ? "changelog" : raw;
      return routes.get(path) ?? routes.get("");
    }
    function routeReady({ key }) {
      if (key === "home") return !!runtime.DDB_HOMEALT;
      if (key === "about") return true;
      if (key === "changelog") return !!runtime.mountChangelog;
      if (key === "er" && (!runtime.boardTools || !runtime.nkMap)) return false;
      return !!runtime.DDB?.tools?.[key];
    }
    const scripts = /* @__PURE__ */ new Map();
    function load(name) {
      const cached = scripts.get(name);
      if (cached) return cached;
      const task = new Promise((resolve, reject) => {
        const el = document.createElement("script");
        el.src = "assets/js/" + name + ".js";
        el.async = false;
        el.onload = () => resolve();
        el.onerror = () => {
          el.remove();
          reject(Error("Failed to load " + name));
        };
        document.head.append(el);
      }).catch((error) => {
        scripts.delete(name);
        throw error;
      });
      scripts.set(name, task);
      return task;
    }
    const loadRecovery = () => load("recovery");
    async function loadStudio() {
      await Promise.all([loadRecovery(), ...false ? [load("next")] : []]);
      await load("studio");
    }
    async function ensureRoute(route) {
      const dependencies = [];
      if (false) dependencies.push(load("next"));
      for (const name of route.scripts) {
        if (["minimap", "board", "er-schema", "recovery"].includes(name)) dependencies.push(load(name));
      }
      await Promise.all(dependencies);
      for (const name of route.scripts) {
        if (name === "er" && runtime.DDB?.tools?.er) continue;
        await load(name);
      }
      if (!routeReady(route)) {
        const entry = route.scripts.at(-1);
        if (entry) scripts.delete(entry);
        throw Error("Missing registration for " + route.key);
      }
    }
    function retry(view, label, action) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "btn";
      button.textContent = label;
      button.addEventListener("click", action, { once: true });
      view.append(button);
    }
    return { parseRoute, ensureRoute, routeReady, loadStudio, loadRecovery, retry };
  }
  Object.assign(window, { createNkRouter: createRouter });
})();
