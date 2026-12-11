(() => {
  "use strict";
  const source = document.currentScript?.src;
  if (!source || window.NexumWidget) return;
  const origin = new URL(source).origin;
  const salePattern = /^(?:(preprod|yaci)-(?:v2-)?[0-9a-f]{64}-(?:0|[1-9]\d{0,4})|demo-(?:arc|canopy|cinder))$/;
  const campaignPattern = /^[a-z0-9][a-z0-9-]{1,47}$/;
  const mounted = new WeakMap();

  function mount(container, options) {
    if (!(container instanceof Element)) throw new TypeError("NexumWidget needs a host element");
    mounted.get(container)?.destroy();
    if (!options || !salePattern.test(options.sale || "")) throw new TypeError("Invalid NEXUM launch ID");
    const network = options.sale.startsWith("demo-") ? "demo" : options.sale.split("-")[0];
    if (options.network && options.network !== network) throw new TypeError("The widget network does not match the launch");
    const theme = ["dark", "light", "auto"].includes(options.theme) ? options.theme : "auto";
    const target = new URL(`/embed/${options.sale}`, origin);
    const checkout = new URL(`/buy/${options.sale}`, origin);
    target.searchParams.set("network", network);
    target.searchParams.set("theme", theme);
    if (network === "demo") for (const url of [target, checkout]) url.searchParams.set("demo", "1");
    if (campaignPattern.test(options.campaign || "")) for (const url of [target, checkout]) url.searchParams.set("campaign", options.campaign);
    if (/^[1-9]\d{0,7}$/.test(String(options.defaultAmount || ""))) for (const url of [target, checkout]) url.searchParams.set("lots", String(options.defaultAmount));

    const host = document.createElement("div");
    const root = host.attachShadow({ mode: "open" });
    const css = document.createElement("style");
    css.textContent = ":host{display:block;max-width:520px;font-family:system-ui,sans-serif}iframe{width:100%;min-height:590px;border:0;border-radius:12px}button,a{font:600 14px system-ui,sans-serif}button{padding:10px 14px;border:1px solid #7274f0;border-radius:8px;color:#fff;background:#5859db;cursor:pointer}a{display:inline-block;color:#6b60e0;padding:.4rem .2rem}dialog{width:min(92vw,520px);border:0;border-radius:12px;padding:10px;color:#f1f5fb;background:#101724}dialog::backdrop{background:#080a15b8}button:focus-visible,a:focus-visible{outline:2px solid #25ae9a;outline-offset:3px}";
    root.append(css);
    const iframe = document.createElement("iframe");
    iframe.title = "NEXUM protected sale checkout preview";
    iframe.src = target.toString();
    iframe.referrerPolicy = "strict-origin-when-cross-origin";
    iframe.loading = "lazy";
    iframe.setAttribute("sandbox", "allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-top-navigation-by-user-activation");
    const fallback = document.createElement("a");
    fallback.textContent = "Open checkout on NEXUM";
    fallback.href = checkout.toString();
    fallback.target = "_blank";
    fallback.rel = "noopener noreferrer";
    if (options.mode === "modal") {
      const dialog = document.createElement("dialog");
      dialog.setAttribute("aria-label", "NEXUM checkout preview");
      const open = document.createElement("button");
      open.textContent = "View launch";
      open.type = "button";
      open.onclick = () => dialog.showModal();
      const close = document.createElement("button");
      close.type = "button";
      close.textContent = "Close preview";
      close.onclick = () => dialog.close();
      dialog.append(close, iframe, fallback);
      root.append(open, dialog);
    } else root.append(iframe, fallback);
    container.append(host);
    const control = { destroy: () => { host.remove(); if (mounted.get(container) === control) mounted.delete(container); } };
    mounted.set(container, control);
    return control;
  }

  window.NexumWidget = Object.freeze({ mount });
  if (!customElements.get("nexum-widget")) {
    class NexumWidgetElement extends HTMLElement {
      static observedAttributes = ["sale", "network", "theme", "campaign", "mode", "default-amount"];
      connectedCallback() { this.render(); }
      disconnectedCallback() { mounted.get(this)?.destroy(); }
      attributeChangedCallback() { if (this.isConnected) this.render(); }
      render() {
        mounted.get(this)?.destroy();
        this.replaceChildren();
        try {
          mount(this, {
            sale: this.getAttribute("sale"), network: this.getAttribute("network"), theme: this.getAttribute("theme"),
            campaign: this.getAttribute("campaign"), mode: this.getAttribute("mode"), defaultAmount: this.getAttribute("default-amount"),
          });
        } catch { this.textContent = "NEXUM widget: check the launch ID and network."; }
      }
    }
    customElements.define("nexum-widget", NexumWidgetElement);
  }
})();
