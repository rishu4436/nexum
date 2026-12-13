(() => {
  "use strict";
  const source = document.currentScript?.src;
  if (!source || window.NexumWidget) return;
  const origin = new URL(source).origin;
  const salePattern = /^(?:(preprod|yaci)-(?:v2-)?[0-9a-f]{64}-(?:0|[1-9]\d{0,4})|demo-(?:arc|canopy|cinder|project-[0-9a-f]{32}))$/;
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
    checkout.searchParams.set("network", network);
    checkout.searchParams.set("theme", theme);
    target.searchParams.set("network", network);
    target.searchParams.set("theme", theme);
    if (network === "demo") for (const url of [target, checkout]) url.searchParams.set("demo", "1");
    if (campaignPattern.test(options.campaign || "")) for (const url of [target, checkout]) url.searchParams.set("campaign", options.campaign);
    if (/^[1-9]\d{0,7}$/.test(String(options.defaultAmount || ""))) for (const url of [target, checkout]) url.searchParams.set("lots", String(options.defaultAmount));

    const accent = /^#[0-9a-f]{6}$/i.test(options.accent || "") ? options.accent : "#71f0c2";
    if(network==="demo")for(const url of [target,checkout])url.searchParams.set("accent",accent);
    const host = document.createElement("div");
    const root = host.attachShadow({ mode: "open" });
    const css = document.createElement("style");
    css.textContent = ":host{display:block;max-width:520px;font-family:system-ui,sans-serif}iframe{width:100%;min-height:590px;border:0;border-radius:12px}button,a{font:600 14px system-ui,sans-serif}button{padding:10px 14px;border:1px solid #71f0c2;border-radius:8px;color:#08241e;background:#71f0c2;cursor:pointer}a{display:inline-block;color:#6b60e0;padding:.4rem .2rem}dialog{width:min(92vw,520px);border:0;border-radius:12px;padding:10px;color:#f1f5fb;background:#11212b}dialog::backdrop{background:#080a15b8}button:focus-visible,a:focus-visible{outline:2px solid #25ae9a;outline-offset:3px}";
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
    const emit = name => container.dispatchEvent(new CustomEvent("nexum:"+name,{detail:{sale:options.sale,network},bubbles:true}));
    const floating=options.mode==="floating", modal=options.mode==="modal";
    const launch=document.createElement("button");
    const surface=document.createElement(modal?"dialog":"div");
    const close=document.createElement("button");
    const corner=options.corner==="left"?"left":"right";
    const icon=["ring","outline"].includes(options.icon)?options.icon:"solid";
    const light=[1,3,5].map(i=>parseInt(accent.slice(i,i+2),16)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);
    const ink=light[0]*.2126+light[1]*.7152+light[2]*.0722>.179?"#07151c":"white";
    css.textContent+=`
      :host{--brand:${accent};--ink:${ink};line-height:1.4}
      [hidden]{display:none!important}*{box-sizing:border-box}
      .toggle{background:var(--brand);color:var(--ink);border:1px solid var(--brand)}
      .float{position:fixed;z-index:2147483000;${corner}:16px;bottom:max(16px,env(safe-area-inset-bottom));width:56px;height:56px;padding:7px;border-radius:50%;box-shadow:0 6px 28px #0004}
      .float img{border-radius:50%;width:100%;height:100%;object-fit:contain}
      .ring{outline:2px solid var(--brand);outline-offset:4px}.outline{background:#10232b;color:var(--brand);border-width:2px}
      .popover{position:fixed;z-index:2147483000;${corner}:12px;bottom:86px;max-width:calc(100vw - 24px);width:360px;padding:8px;border:1px solid #38515a;border-radius:20px;background:#09151c;box-shadow:0 18px 60px #0006}
      .popover,dialog{max-height:calc(100dvh - 104px);overflow:auto}
      .popover iframe,dialog iframe{display:block;min-height:0;height:min(590px,calc(100dvh - 205px))}
      .close{display:block;margin:0 0 4px auto;padding:6px 10px;background:transparent;color:white;border:0}
      .popover a,dialog a{color:#a5efdb}
    `;
    launch.type=close.type="button";launch.className="toggle";launch.textContent="View launch";
    launch.setAttribute("aria-expanded","false");close.className="close";close.textContent="Close preview ×";
    const toggle=(show)=>{
      if(!modal&&!floating)return;
      if(modal){if(show&&!surface.open)surface.showModal();else if(!show&&surface.open)surface.close();}
      else surface.hidden=!show;
      launch.setAttribute("aria-expanded",String(show));
      if(show)close.focus();else launch.focus();
      emit(show?"open":"close");
    };
    const escape=e=>{if(e.key==="Escape"&&launch.getAttribute("aria-expanded")==="true"){e.preventDefault();toggle(false);}};
    if(modal||floating){
      surface.setAttribute("aria-label","NEXUM checkout preview");
      if(floating){
        launch.className+=" float "+icon;
        launch.setAttribute("aria-label","Toggle NEXUM launch");
        launch.textContent="N";
        if(/^[A-Za-z0-9_-]{43}$/.test(options.logo||"")){
          const img=document.createElement("img");
          img.alt="";img.src=new URL("/artwork/launch/"+options.logo,origin).href;
          img.onerror=()=>{launch.textContent="N";};launch.replaceChildren(img);
        }
        surface.className="popover";surface.setAttribute("role","dialog");surface.hidden=true;
      }else surface.addEventListener("cancel",escape);
      launch.onclick=()=>toggle(launch.getAttribute("aria-expanded")!=="true");
      close.onclick=()=>toggle(false);
      root.addEventListener("keydown",escape);
      surface.append(close,iframe,fallback);root.append(launch,surface);
    }else root.append(iframe,fallback);
    iframe.addEventListener("load",()=>emit("load"));
    container.append(host);
    const control={open:()=>toggle(true),close:()=>toggle(false),refresh:()=>{iframe.src=target.toString();},
      destroy:()=>{host.remove();if(mounted.get(container)===control)mounted.delete(container);}};
    mounted.set(container, control);
    return control;
  }

  window.NexumWidget = Object.freeze({ mount });
  if (!customElements.get("nexum-widget")) {
    class NexumWidgetElement extends HTMLElement {
      static observedAttributes = ["sale", "network", "theme", "campaign", "mode", "default-amount", "accent", "corner", "icon", "logo"];
      connectedCallback() { this.render(); }
      disconnectedCallback() { mounted.get(this)?.destroy(); }
      attributeChangedCallback() { if (this.isConnected) this.render(); }
      render() {
        mounted.get(this)?.destroy();
        this.replaceChildren();
        try {
          mount(this, {
            sale: this.getAttribute("sale"), network: this.getAttribute("network"), theme: this.getAttribute("theme"),
            accent:this.getAttribute("accent"),corner:this.getAttribute("corner"),icon:this.getAttribute("icon"),logo:this.getAttribute("logo"),
            campaign: this.getAttribute("campaign"), mode: this.getAttribute("mode"), defaultAmount: this.getAttribute("default-amount"),
          });
        } catch { this.textContent = "NEXUM widget: check the launch ID and network."; }
      }
    }
    customElements.define("nexum-widget", NexumWidgetElement);
  }
})();
