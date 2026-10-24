import type { APIRoute } from "astro";
import { notFound, WOMPI_MOCK } from "@/lib/wompi-mock";

export const prerender = false;

// Reemplaza a https://checkout.wompi.co/widget.js SOLO en desarrollo con PUBLIC_WOMPI_MOCK=true.
const WIDGET = String.raw`(function () {
  var money = function (cents) {
    return new Intl.NumberFormat("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 }).format(cents / 100);
  };

  function WidgetCheckout(config) {
    this.config = config;
  }

  WidgetCheckout.prototype.open = function (callback) {
    var cfg = this.config;
    var overlay = document.createElement("div");
    overlay.style.cssText =
      "position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;font-family:system-ui,sans-serif;padding:16px";

    var box = document.createElement("div");
    box.style.cssText = "background:#fff;color:#111;border-radius:14px;padding:24px;width:min(100%,380px);box-shadow:0 20px 60px rgba(0,0,0,.4)";

    var tag = document.createElement("div");
    tag.textContent = "SIMULADOR DE WOMPI · SOLO DESARROLLO";
    tag.style.cssText = "font-size:10px;letter-spacing:.12em;font-weight:700;color:#b45309;margin-bottom:10px";

    var amount = document.createElement("div");
    amount.textContent = money(cfg.amountInCents);
    amount.style.cssText = "font-size:30px;font-weight:700;margin-bottom:4px";

    var ref = document.createElement("div");
    ref.textContent = "Referencia: " + cfg.reference;
    ref.style.cssText = "font-size:11px;color:#666;word-break:break-all;margin-bottom:18px";

    var error = document.createElement("div");
    error.style.cssText = "display:none;color:#b91c1c;font-size:13px;margin-bottom:12px";

    box.append(tag, amount, ref, error);

    function choose(status) {
      var buttons = box.querySelectorAll("button");
      buttons.forEach(function (b) { b.disabled = true; });
      fetch("/api/mock-wompi/transactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reference: cfg.reference,
          amountInCents: cfg.amountInCents,
          currency: cfg.currency,
          signature: cfg.signature && cfg.signature.integrity,
          status: status,
          customerData: cfg.customerData,
          shippingAddress: cfg.shippingAddress,
        }),
      })
        .then(function (res) { return res.json().then(function (data) { return { ok: res.ok, data: data }; }); })
        .then(function (r) {
          if (!r.ok) throw new Error(r.data.error || "Error del simulador");
          overlay.remove();
          callback({ transaction: { id: r.data.id, status: r.data.status } });
        })
        .catch(function (e) {
          error.textContent = e.message;
          error.style.display = "block";
          buttons.forEach(function (b) { b.disabled = false; });
        });
    }

    function button(label, color, status) {
      var b = document.createElement("button");
      b.type = "button";
      b.textContent = label;
      b.style.cssText = "display:block;width:100%;margin-bottom:8px;padding:12px;border:0;border-radius:9px;font-size:14px;font-weight:600;color:#fff;cursor:pointer;background:" + color;
      b.addEventListener("click", function () { choose(status); });
      return b;
    }

    box.append(
      button("Aprobar pago", "#16a34a", "APPROVED"),
      button("Dejar pago pendiente", "#d97706", "PENDING"),
      button("Rechazar pago", "#dc2626", "DECLINED")
    );

    var cancel = document.createElement("button");
    cancel.type = "button";
    cancel.textContent = "Cancelar";
    cancel.style.cssText = "display:block;width:100%;padding:8px;border:0;background:none;color:#666;font-size:13px;cursor:pointer";
    cancel.addEventListener("click", function () { overlay.remove(); });
    box.append(cancel);

    overlay.append(box);
    document.body.append(overlay);
  };

  window.WidgetCheckout = WidgetCheckout;
})();`;

export const GET: APIRoute = () => {
  if (!WOMPI_MOCK) return notFound();
  return new Response(WIDGET, { headers: { "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "no-store" } });
};
