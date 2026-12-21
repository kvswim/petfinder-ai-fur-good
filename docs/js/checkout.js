// Simulated checkout modal. Clearly labeled; never processes a real payment.

const SIM_TEXT = "Simulated checkout - Stripe test-mode demo, no real payment is processed";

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
  if (!/^\d{16}$/.test(digits)) return "Card number must be 16 digits (demo: try 4242 4242 4242 4242).";
  const m = String(expiry).match(/^(\d{2})\s*\/\s*(\d{2})$/);
  if (!m) return "Expiry must be MM/YY.";
  const month = Number(m[1]);
  if (month < 1 || month > 12) return "Expiry month must be 01-12.";
  if (!/^\d{3,4}$/.test(String(cvc))) return "CVC must be 3-4 digits.";
  return null;
}

// Open the simulated Stripe-test-mode modal. Calls onPaid(amount) on success.
export function openCheckoutModal({ petName, tier, onPaid, onClose }) {
  if (typeof document === "undefined") throw new Error("checkout requires a DOM");

  const backdrop = el("div", { className: "modal-backdrop", role: "dialog", "aria-modal": "true", "aria-label": "Simulated checkout" });
  const modal = el("div", { className: "modal" });

  const title = el("h3", {}, "Donate to " + petName + " — " + tier.tier_label + " ($" + tier.amount + ")");
  const banner = el("p", { className: "sim-banner" }, SIM_TEXT);
  const note = el("p", { className: "muted" }, "Stripe test mode (plain text; no brand logos in this demo). Fields are validated locally and never sent anywhere.");

  const form = el("form", { novalidate: "" });
  const numberInput = el("input", { type: "text", id: "cc-number", autocomplete: "off", inputmode: "numeric", placeholder: "4242 4242 4242 4242" });
  const expiryInput = el("input", { type: "text", id: "cc-expiry", autocomplete: "off", placeholder: "12/28" });
  const cvcInput = el("input", { type: "text", id: "cc-cvc", autocomplete: "off", inputmode: "numeric", placeholder: "123" });

  form.append(
    el("label", { for: "cc-number" }, "Card number"), numberInput,
    el("p", { className: "field-error", id: "err-number", role: "alert" }),
    el("label", { for: "cc-expiry" }, "Expiry (MM/YY)"), expiryInput,
    el("label", { for: "cc-cvc" }, "CVC"), cvcInput,
    el("p", { className: "field-error", id: "err-general", role: "alert" })
  );

  const payBtn = el("button", { type: "submit", className: "btn" }, "Pay $" + tier.amount + " (simulated)");
  const cancelBtn = el("button", { type: "button", className: "btn secondary" }, "Cancel");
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
