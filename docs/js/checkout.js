// Simulated checkout modal. Clearly labeled; never processes a real payment.

import { t } from "./i18n.js";

const SIM_TEXT_KEY = "checkout.banner"; // required simulated-payment label; EN value is verbatim

function el(tag, attrs = {}, text) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "className") node.className = v;
    else node.setAttribute(k, v);
  }
  if (text !== undefined) node.textContent = text;
  return node;
}

// Very light client-side fake validation: 16 digits (spaces ok), MM/YY in the
// future-ish range, 3-4 digit CVC. Nothing is transmitted anywhere.
export function validateFakeCard({ number, expiry, cvc }) {
  const digits = String(number).replace(/\s+/g, "");
  if (!/^\d{16}$/.test(digits)) return t("checkout.err_number");
  const m = String(expiry).match(/^(\d{2})\s*\/\s*(\d{2})$/);
  if (!m) return t("checkout.err_expiry_format");
  const month = Number(m[1]);
  if (month < 1 || month > 12) return t("checkout.err_expiry_month");
  if (!/^\d{3,4}$/.test(String(cvc))) return t("checkout.err_cvc");
  return null;
}

// Open the simulated Stripe-test-mode modal. Calls onPaid(amount) on success.
export function openCheckoutModal({ petName, tier, onPaid, onClose }) {
  if (typeof document === "undefined") throw new Error("checkout requires a DOM");

  const backdrop = el("div", { className: "modal-backdrop", role: "dialog", "aria-modal": "true", "aria-label": t("checkout.aria") });
  const modal = el("div", { className: "modal" });

  const title = el("h3", {}, t("checkout.title", { pet: petName, tier: tier.tier_label, amount: tier.amount }));
  const banner = el("p", { className: "sim-banner" }, t(SIM_TEXT_KEY));
  const note = el("p", { className: "muted" }, t("checkout.note"));

  const form = el("form", { novalidate: "" });
  const numberInput = el("input", { type: "text", id: "cc-number", autocomplete: "off", inputmode: "numeric", placeholder: "4242 4242 4242 4242" });
  const expiryInput = el("input", { type: "text", id: "cc-expiry", autocomplete: "off", placeholder: "12/28" });
  const cvcInput = el("input", { type: "text", id: "cc-cvc", autocomplete: "off", inputmode: "numeric", placeholder: "123" });

  form.append(
    el("label", { for: "cc-number" }, t("checkout.card")), numberInput,
    el("p", { className: "field-error", id: "err-number", role: "alert" }),
    el("label", { for: "cc-expiry" }, t("checkout.expiry")), expiryInput,
    el("label", { for: "cc-cvc" }, t("checkout.cvc")), cvcInput,
    el("p", { className: "field-error", id: "err-general", role: "alert" })
  );

  const payBtn = el("button", { type: "submit", className: "btn" }, t("checkout.pay", { amount: tier.amount }));
  const cancelBtn = el("button", { type: "button", className: "btn secondary" }, t("common.cancel"));
  const btnRow = el("div", { style: "display:flex;gap:0.5rem;margin-top:0.75rem" });
  btnRow.append(payBtn, cancelBtn);
  form.appendChild(btnRow);

  modal.append(title, banner, note, form);
  backdrop.appendChild(modal);
  document.body.appendChild(backdrop);
  numberInput.focus();

  function onEsc(ev) {
    if (ev.key === "Escape") close();
  }

  function close() {
    document.removeEventListener("keydown", onEsc);
    backdrop.remove();
    if (onClose) onClose();
  }

  cancelBtn.addEventListener("click", close);
  backdrop.addEventListener("click", (ev) => {
    if (ev.target === backdrop) close();
  });
  document.addEventListener("keydown", onEsc);

  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    const generalErr = modal.querySelector("#err-general");
    const err = validateFakeCard({ number: numberInput.value, expiry: expiryInput.value, cvc: cvcInput.value });
    if (err) {
      generalErr.textContent = err;
      return;
    }
    generalErr.textContent = "";
    close();
    if (onPaid) onPaid(tier.amount);
  });

  return { close };
}
