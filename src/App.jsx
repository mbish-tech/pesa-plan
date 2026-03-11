import { useState, useEffect, useReducer, useRef } from "react";

/*
 ╔══════════════════════════════════════════════════════╗
 ║  PESA PLAN — Personal Finance Tracker               ║
 ║  Features: M-Pesa SMS parser, recurring expenses,   ║
 ║  savings goals, daily budgeting, category tracking   ║
 ╚══════════════════════════════════════════════════════╝
*/

// ─── Data ───────────────────────────────────────────
const CATEGORIES = [
  { name: "Food & Drinks", icon: "🍽️", color: "#FF6B6B" },
  { name: "Transport", icon: "🚌", color: "#4ECDC4" },
  { name: "Bills & Utilities", icon: "⚡", color: "#FFD93D" },
  { name: "Shopping", icon: "🛍️", color: "#C084FC" },
  { name: "Entertainment", icon: "🎬", color: "#FB923C" },
  { name: "Health", icon: "💊", color: "#34D399" },
  { name: "M-Pesa", icon: "📱", color: "#4ADE80" },
  { name: "Savings", icon: "🏦", color: "#60A5FA" },
  { name: "Other", icon: "📦", color: "#94A3B8" },
];

const RECURRING_PERIODS = ["Weekly", "Monthly", "Yearly"];

const initialState = {
  balance: 0,
  nextPayday: "",
  nextPayAmount: 0,
  expenses: [],
  recurringExpenses: [],
  savingsGoals: [],
  setupDone: false,
  view: "dashboard",
  modalData: null,
};

// ─── M-Pesa SMS Parser ─────────────────────────────
function parseMpesaSMS(sms) {
  const results = [];
  // Split by line in case multiple messages pasted
  const messages = sms.split(/\n{2,}/).filter(Boolean);

  for (const msg of messages) {
    const text = msg.trim();
    let parsed = null;

    // Sent money: "Confirmed. Ksh1,500.00 sent to JOHN DOE"
    const sentMatch = text.match(/Confirmed\.?\s*Ksh?([\d,]+\.?\d*)\s*sent\s*to\s+([A-Z\s]+)/i);
    if (sentMatch) {
      parsed = {
        amount: parseFloat(sentMatch[1].replace(/,/g, "")),
        description: `Sent to ${sentMatch[2].trim()}`,
        type: "expense",
        category: "M-Pesa",
      };
    }

    // Received money: "received Ksh2,000.00 from JANE DOE"
    const recvMatch = text.match(/received\s*Ksh?([\d,]+\.?\d*)\s*from\s+([A-Z\s]+)/i);
    if (recvMatch) {
      parsed = {
        amount: parseFloat(recvMatch[1].replace(/,/g, "")),
        description: `Received from ${recvMatch[2].trim()}`,
        type: "income",
        category: "M-Pesa",
      };
    }

    // Paid to (paybill/till): "Ksh500.00 paid to SHOP NAME"
    const paidMatch = text.match(/Ksh?([\d,]+\.?\d*)\s*paid\s*to\s+([A-Z0-9\s\-\.]+)/i);
    if (paidMatch) {
      parsed = {
        amount: parseFloat(paidMatch[1].replace(/,/g, "")),
        description: `Paid to ${paidMatch[2].trim()}`,
        type: "expense",
        category: "M-Pesa",
      };
    }

    // Withdrawal: "Withdraw Ksh1,000.00 from"
    const withdrawMatch = text.match(/[Ww]ithdraw(?:al)?\s*(?:of\s*)?Ksh?([\d,]+\.?\d*)/i);
    if (withdrawMatch) {
      parsed = {
        amount: parseFloat(withdrawMatch[1].replace(/,/g, "")),
        description: "M-Pesa Withdrawal",
        type: "expense",
        category: "M-Pesa",
      };
    }

    // Balance after: "New M-PESA balance is Ksh5,230.00" or "M-PESA balance is Ksh..."
    const balMatch = text.match(/balance\s*(?:is|was)\s*Ksh?([\d,]+\.?\d*)/i);

    // Transaction cost
    const costMatch = text.match(/[Tt]ransaction\s*cost,?\s*Ksh?([\d,]+\.?\d*)/i);

    if (parsed) {
      if (balMatch) parsed.newBalance = parseFloat(balMatch[1].replace(/,/g, ""));
      if (costMatch) parsed.txCost = parseFloat(costMatch[1].replace(/,/g, ""));
      results.push(parsed);
    }
  }
  return results;
}

// ─── Reducer ────────────────────────────────────────
function reducer(state, action) {
  switch (action.type) {
    case "SETUP":
      return { ...state, balance: action.balance, nextPayday: action.nextPayday, nextPayAmount: action.nextPayAmount, setupDone: true, view: "dashboard" };
    case "ADD_EXPENSE":
      return { ...state, balance: state.balance - action.amount, expenses: [{ id: Date.now(), description: action.description, amount: action.amount, category: action.category, date: new Date().toISOString() }, ...state.expenses], view: "dashboard" };
    case "ADD_INCOME":
      return { ...state, balance: state.balance + action.amount, expenses: [{ id: Date.now(), description: action.description, amount: -action.amount, category: action.category || "Income", date: new Date().toISOString() }, ...state.expenses], view: "dashboard" };
    case "ADD_MPESA_TRANSACTIONS": {
      let bal = state.balance;
      const newExpenses = action.transactions.map((tx, i) => {
        if (tx.type === "expense") bal -= tx.amount;
        else bal += tx.amount;
        return { id: Date.now() + i, description: tx.description, amount: tx.type === "income" ? -tx.amount : tx.amount, category: tx.category, date: new Date().toISOString() };
      });
      // If last tx has balance info, use that instead
      const lastTx = action.transactions[action.transactions.length - 1];
      if (lastTx?.newBalance !== undefined) bal = lastTx.newBalance;
      return { ...state, balance: action.useNewBalance && lastTx?.newBalance !== undefined ? lastTx.newBalance : bal, expenses: [...newExpenses, ...state.expenses], view: "dashboard" };
    }
    case "DELETE_EXPENSE": {
      const exp = state.expenses.find(e => e.id === action.id);
      if (!exp) return state;
      const adj = exp.category === "Income" || exp.amount < 0 ? exp.amount : exp.amount;
      return { ...state, balance: state.balance + adj, expenses: state.expenses.filter(e => e.id !== action.id) };
    }
    case "ADD_RECURRING":
      return { ...state, recurringExpenses: [...state.recurringExpenses, { id: Date.now(), ...action.data }], view: "dashboard" };
    case "DELETE_RECURRING":
      return { ...state, recurringExpenses: state.recurringExpenses.filter(r => r.id !== action.id) };
    case "ADD_SAVINGS_GOAL":
      return { ...state, savingsGoals: [...state.savingsGoals, { id: Date.now(), name: action.name, target: action.target, saved: 0 }] };
    case "ADD_TO_SAVINGS": {
      const goal = state.savingsGoals.find(g => g.id === action.id);
      if (!goal) return state;
      return {
        ...state,
        balance: state.balance - action.amount,
        savingsGoals: state.savingsGoals.map(g => g.id === action.id ? { ...g, saved: g.saved + action.amount } : g),
        expenses: [{ id: Date.now(), description: `Savings: ${goal.name}`, amount: action.amount, category: "Savings", date: new Date().toISOString() }, ...state.expenses],
      };
    }
    case "DELETE_SAVINGS_GOAL":
      return { ...state, savingsGoals: state.savingsGoals.filter(g => g.id !== action.id) };
    case "SET_VIEW":
      return { ...state, view: action.view, modalData: action.modalData || null };
    case "UPDATE_SETTINGS":
      return { ...state, balance: action.balance ?? state.balance, nextPayday: action.nextPayday ?? state.nextPayday, nextPayAmount: action.nextPayAmount ?? state.nextPayAmount, view: "dashboard" };
    case "RESET":
      return { ...initialState };
    default:
      return state;
  }
}

function usePersistentReducer() {
  const [state, dispatch] = useReducer(reducer, initialState, () => {
    try { return window.__pesaPlanState || initialState; } catch { return initialState; }
  });
  useEffect(() => { window.__pesaPlanState = state; }, [state]);
  return [state, dispatch];
}

// ─── Helpers ────────────────────────────────────────
const fmt = (n) => Math.abs(n).toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const daysUntil = (d) => { if (!d) return null; const t = new Date(); t.setHours(0,0,0,0); const p = new Date(d+"T00:00:00"); return Math.max(0, Math.ceil((p-t)/(864e5))); };
const dailyBudget = (bal, d) => { const days = daysUntil(d); return (!days || days===0) ? bal : bal/days; };
const todayStr = () => new Date().toDateString();

const recurringMonthly = (list) => list.reduce((sum, r) => {
  if (r.period === "Weekly") return sum + r.amount * 4.33;
  if (r.period === "Yearly") return sum + r.amount / 12;
  return sum + r.amount;
}, 0);

// ─── Animated Number ────────────────────────────────
function AnimNum({ value, prefix="", className="" }) {
  const [display, setDisplay] = useState(value);
  const ref = useRef(value);
  useEffect(() => {
    const start = ref.current;
    const end = value;
    const dur = 400;
    const st = performance.now();
    const tick = (now) => {
      const p = Math.min((now - st) / dur, 1);
      const ease = 1 - Math.pow(1 - p, 3);
      setDisplay(start + (end - start) * ease);
      if (p < 1) requestAnimationFrame(tick);
      else ref.current = end;
    };
    requestAnimationFrame(tick);
  }, [value]);
  return <span className={className}>{prefix}{fmt(display)}</span>;
}

// ─── Styles (CSS-in-JS with CSS custom properties) ──
const CSS = `
@import url('https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=JetBrains+Mono:wght@500;600&display=swap');

:root {
  --bg: #0C0F14;
  --surface: #151920;
  --surface2: #1C2130;
  --surface3: #232938;
  --border: rgba(255,255,255,0.06);
  --border2: rgba(255,255,255,0.1);
  --text: #E8ECF4;
  --text2: #8B95A8;
  --text3: #5A6478;
  --accent: #4ADE80;
  --accent2: #22C55E;
  --danger: #EF4444;
  --danger2: #DC2626;
  --warning: #F59E0B;
  --blue: #3B82F6;
  --radius: 16px;
  --radius-sm: 10px;
  --radius-xs: 8px;
  --font: 'Plus Jakarta Sans', system-ui, sans-serif;
  --mono: 'JetBrains Mono', monospace;
}

* { box-sizing: border-box; margin: 0; padding: 0; }
html, body, #root { height: 100%; }

body {
  font-family: var(--font);
  background: var(--bg);
  color: var(--text);
  -webkit-font-smoothing: antialiased;
  overscroll-behavior: none;
}

/* PWA-style status bar area */
.app-shell {
  max-width: 430px;
  margin: 0 auto;
  min-height: 100vh;
  position: relative;
  background: var(--bg);
}

/* ── Setup ── */
.setup-wrap {
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding: 24px 20px;
  background: radial-gradient(ellipse at 50% 0%, rgba(74,222,128,0.08) 0%, transparent 60%);
}
.setup-logo {
  width: 72px; height: 72px;
  background: linear-gradient(135deg, var(--accent), #059669);
  border-radius: 20px;
  display: flex; align-items: center; justify-content: center;
  font-size: 32px;
  margin: 0 auto 20px;
  box-shadow: 0 8px 32px rgba(74,222,128,0.25);
}
.setup-title {
  font-size: 32px; font-weight: 800; text-align: center;
  letter-spacing: -0.8px; margin-bottom: 6px;
  background: linear-gradient(135deg, #fff, var(--text2));
  -webkit-background-clip: text; -webkit-text-fill-color: transparent;
}
.setup-sub {
  font-size: 15px; color: var(--text2); text-align: center;
  margin-bottom: 36px; line-height: 1.5;
}
.setup-card {
  background: var(--surface);
  border-radius: 24px;
  padding: 28px 22px;
  border: 1px solid var(--border);
}
.setup-footer {
  text-align: center; margin-top: 20px;
  font-size: 12px; color: var(--text3);
}

/* ── Inputs ── */
.field { margin-bottom: 20px; }
.field-label {
  display: block; font-size: 12px; font-weight: 600;
  color: var(--text2); text-transform: uppercase;
  letter-spacing: 0.8px; margin-bottom: 8px;
}
.money-wrap {
  display: flex; align-items: center;
  background: var(--surface2); border-radius: var(--radius-sm);
  border: 1.5px solid var(--border);
  padding: 0 14px; transition: border-color 0.2s;
}
.money-wrap:focus-within { border-color: var(--accent); }
.money-prefix {
  font-family: var(--mono); font-size: 13px;
  font-weight: 600; color: var(--text3); margin-right: 8px;
}
.money-input {
  flex: 1; border: none; background: transparent;
  font-family: var(--mono); font-size: 24px; font-weight: 600;
  padding: 14px 0; outline: none; color: var(--text);
  width: 100%;
}
.money-input::placeholder { color: var(--text3); }
.text-input {
  width: 100%; background: var(--surface2);
  border: 1.5px solid var(--border); border-radius: var(--radius-sm);
  padding: 14px 16px; font-size: 15px; font-family: var(--font);
  outline: none; color: var(--text); transition: border-color 0.2s;
}
.text-input:focus { border-color: var(--accent); }
.text-input::placeholder { color: var(--text3); }
input[type="date"].text-input { color-scheme: dark; }

/* ── Buttons ── */
.btn-primary {
  width: 100%; padding: 16px; border-radius: var(--radius-sm);
  border: none; font-family: var(--font); font-size: 15px;
  font-weight: 700; cursor: pointer;
  background: linear-gradient(135deg, var(--accent), var(--accent2));
  color: #0C0F14; transition: all 0.2s;
  box-shadow: 0 4px 16px rgba(74,222,128,0.2);
}
.btn-primary:active { transform: scale(0.98); }
.btn-primary:disabled { opacity: 0.3; cursor: default; }
.btn-danger {
  width: 100%; padding: 14px; border-radius: var(--radius-sm);
  border: 1.5px solid rgba(239,68,68,0.2); background: transparent;
  color: var(--danger); font-family: var(--font); font-size: 14px;
  font-weight: 600; cursor: pointer; margin-top: 12px;
}
.btn-secondary {
  padding: 10px 18px; border-radius: var(--radius-xs);
  border: 1.5px solid var(--border2); background: var(--surface2);
  color: var(--text); font-family: var(--font); font-size: 13px;
  font-weight: 600; cursor: pointer; transition: all 0.15s;
}
.btn-secondary:hover { background: var(--surface3); }
.btn-ghost {
  background: none; border: none; color: var(--text2);
  font-family: var(--font); font-size: 14px; cursor: pointer;
  padding: 4px 0; font-weight: 500;
}
.btn-back {
  background: none; border: none; color: var(--text2);
  font-family: var(--font); font-size: 15px; cursor: pointer;
  padding: 0; font-weight: 500; display: flex; align-items: center; gap: 4px;
}

/* ── Dashboard ── */
.dash { padding: 16px 16px 120px; }
.dash-header {
  display: flex; justify-content: space-between; align-items: center;
  margin-bottom: 20px;
}
.dash-brand {
  font-size: 20px; font-weight: 800;
  background: linear-gradient(135deg, var(--accent), #fff);
  -webkit-background-clip: text; -webkit-text-fill-color: transparent;
  letter-spacing: -0.5px;
}
.settings-icon {
  width: 38px; height: 38px; border-radius: 12px;
  background: var(--surface2); border: 1px solid var(--border);
  display: flex; align-items: center; justify-content: center;
  font-size: 18px; cursor: pointer; transition: background 0.2s;
}
.settings-icon:hover { background: var(--surface3); }

/* Hero card */
.hero {
  background: linear-gradient(145deg, var(--surface), var(--surface2));
  border-radius: 24px; padding: 28px 24px 22px;
  border: 1px solid var(--border);
  margin-bottom: 12px; position: relative; overflow: hidden;
}
.hero::before {
  content: ''; position: absolute; top: -60px; right: -40px;
  width: 180px; height: 180px;
  background: radial-gradient(circle, rgba(74,222,128,0.1) 0%, transparent 70%);
  pointer-events: none;
}
.hero-label { font-size: 12px; color: var(--text3); font-weight: 600; text-transform: uppercase; letter-spacing: 1px; margin-bottom: 8px; }
.hero-amount {
  font-family: var(--mono); font-size: 38px; font-weight: 700;
  letter-spacing: -1px; margin-bottom: 16px; position: relative;
}
.hero-amount .prefix { font-size: 18px; color: var(--text3); margin-right: 4px; font-weight: 500; }
.hero-chips { display: flex; flex-wrap: wrap; gap: 8px; }
.chip {
  font-size: 12px; padding: 6px 12px; border-radius: 20px;
  background: var(--surface3); color: var(--text2); font-weight: 500;
  display: flex; align-items: center; gap: 5px;
  border: 1px solid var(--border);
}

/* Stats row */
.stats-row { display: flex; gap: 10px; margin-bottom: 14px; }
.stat-card {
  flex: 1; background: var(--surface); border-radius: var(--radius);
  padding: 16px; border: 1px solid var(--border);
}
.stat-label { font-size: 11px; color: var(--text3); font-weight: 600; text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 6px; }
.stat-value { font-family: var(--mono); font-size: 18px; font-weight: 700; }

/* Quick actions */
.quick-actions { display: flex; gap: 10px; margin-bottom: 24px; }
.qa-btn {
  flex: 1; padding: 14px; border-radius: var(--radius);
  border: none; font-family: var(--font); font-size: 14px;
  font-weight: 700; cursor: pointer; display: flex;
  align-items: center; justify-content: center; gap: 8px;
  transition: transform 0.1s;
}
.qa-btn:active { transform: scale(0.97); }
.qa-expense { background: rgba(239,68,68,0.12); color: var(--danger); border: 1px solid rgba(239,68,68,0.15); }
.qa-income { background: rgba(74,222,128,0.12); color: var(--accent); border: 1px solid rgba(74,222,128,0.15); }
.qa-mpesa { background: rgba(74,222,128,0.08); color: #4ADE80; border: 1px solid rgba(74,222,128,0.12); }

/* Section */
.section { margin-bottom: 24px; }
.section-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; }
.section-title { font-size: 15px; font-weight: 700; color: var(--text); }
.see-all { font-size: 13px; color: var(--text3); cursor: pointer; background: none; border: none; font-family: var(--font); font-weight: 500; }

/* Category bar */
.cat-bar { display: flex; height: 8px; border-radius: 4px; overflow: hidden; gap: 2px; margin-bottom: 14px; }
.cat-seg { border-radius: 3px; min-width: 4px; transition: width 0.5s ease; }
.cat-legend { display: flex; flex-direction: column; gap: 8px; }
.cat-legend-item { display: flex; align-items: center; gap: 8px; font-size: 13px; }
.cat-dot { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; }
.cat-name { flex: 1; color: var(--text2); font-weight: 500; }
.cat-amt { font-family: var(--mono); font-weight: 600; font-size: 13px; color: var(--text); }

/* Transaction list */
.tx-list { display: flex; flex-direction: column; gap: 3px; }
.tx-item {
  display: flex; align-items: center; gap: 12px;
  padding: 12px 14px; background: var(--surface);
  border-radius: var(--radius-sm); border: 1px solid var(--border);
  transition: background 0.15s;
}
.tx-icon {
  width: 40px; height: 40px; border-radius: 12px;
  display: flex; align-items: center; justify-content: center;
  font-size: 18px; flex-shrink: 0;
}
.tx-info { flex: 1; min-width: 0; }
.tx-desc { font-size: 14px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; display: block; }
.tx-date { font-size: 12px; color: var(--text3); margin-top: 2px; }
.tx-right { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }
.tx-amount { font-family: var(--mono); font-size: 14px; font-weight: 700; }
.tx-delete {
  background: none; border: none; color: var(--text3);
  font-size: 14px; cursor: pointer; padding: 4px; border-radius: 6px;
  opacity: 0.5; transition: opacity 0.2s;
}
.tx-delete:hover { opacity: 1; color: var(--danger); }

/* Category picker */
.cat-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
.cat-btn {
  display: flex; flex-direction: column; align-items: center; gap: 6px;
  padding: 14px 6px; border-radius: var(--radius-sm);
  border: 1.5px solid var(--border); background: var(--surface2);
  cursor: pointer; font-family: var(--font); transition: all 0.15s;
}
.cat-btn.active { border-color: var(--accent); background: rgba(74,222,128,0.08); }
.cat-btn-icon { font-size: 22px; }
.cat-btn-name { font-size: 11px; font-weight: 600; color: var(--text2); }

/* Form page */
.form-page { padding: 20px 16px 40px; }
.form-header { display: flex; align-items: center; gap: 14px; margin-bottom: 28px; }
.form-title { font-size: 22px; font-weight: 800; letter-spacing: -0.5px; }

/* Savings */
.goal-card {
  background: var(--surface); border-radius: var(--radius);
  padding: 18px; border: 1px solid var(--border); margin-bottom: 10px;
}
.goal-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }
.goal-name { font-size: 15px; font-weight: 700; }
.goal-amounts { font-family: var(--mono); font-size: 13px; color: var(--text2); margin-bottom: 10px; }
.goal-bar-track {
  height: 8px; background: var(--surface3); border-radius: 4px; overflow: hidden; margin-bottom: 12px;
}
.goal-bar-fill {
  height: 100%; border-radius: 4px; transition: width 0.5s ease;
  background: linear-gradient(90deg, var(--accent), var(--accent2));
}
.goal-actions { display: flex; gap: 8px; }

/* Recurring */
.rec-item {
  display: flex; align-items: center; justify-content: space-between;
  padding: 14px 16px; background: var(--surface);
  border-radius: var(--radius-sm); border: 1px solid var(--border);
  margin-bottom: 6px;
}
.rec-info { flex: 1; }
.rec-name { font-size: 14px; font-weight: 600; }
.rec-detail { font-size: 12px; color: var(--text3); margin-top: 2px; }
.rec-amount { font-family: var(--mono); font-size: 14px; font-weight: 700; color: var(--danger); }

/* M-Pesa paste area */
.mpesa-area {
  width: 100%; min-height: 140px; background: var(--surface2);
  border: 1.5px dashed var(--border2); border-radius: var(--radius);
  padding: 16px; font-family: var(--font); font-size: 14px;
  color: var(--text); outline: none; resize: vertical;
}
.mpesa-area:focus { border-color: var(--accent); }
.mpesa-area::placeholder { color: var(--text3); }
.mpesa-results {
  margin-top: 16px; background: var(--surface2);
  border-radius: var(--radius-sm); padding: 16px;
  border: 1px solid var(--border);
}
.mpesa-tx { padding: 10px 0; border-bottom: 1px solid var(--border); }
.mpesa-tx:last-child { border-bottom: none; }

/* Empty state */
.empty {
  padding: 36px 20px; text-align: center;
  background: var(--surface); border-radius: var(--radius);
  border: 1px dashed var(--border2);
}
.empty-text { color: var(--text3); font-size: 14px; }

/* Nav bar */
.nav {
  position: fixed; bottom: 0; left: 50%; transform: translateX(-50%);
  width: 100%; max-width: 430px;
  background: rgba(12,15,20,0.92); backdrop-filter: blur(20px);
  border-top: 1px solid var(--border);
  display: flex; padding: 8px 8px 20px; gap: 4px;
  z-index: 100;
}
.nav-btn {
  flex: 1; display: flex; flex-direction: column;
  align-items: center; gap: 3px; padding: 8px 4px;
  background: none; border: none; cursor: pointer;
  border-radius: var(--radius-xs); transition: all 0.15s;
  font-family: var(--font);
}
.nav-icon { font-size: 22px; }
.nav-label { font-size: 10px; font-weight: 600; color: var(--text3); }
.nav-btn.active .nav-label { color: var(--accent); }
.nav-btn.active { background: rgba(74,222,128,0.08); }

/* Animations */
@keyframes slideUp {
  from { opacity: 0; transform: translateY(16px); }
  to { opacity: 1; transform: translateY(0); }
}
.animate-in { animation: slideUp 0.35s cubic-bezier(0.16, 1, 0.3, 1) forwards; }
.delay-1 { animation-delay: 0.05s; opacity: 0; }
.delay-2 { animation-delay: 0.1s; opacity: 0; }
.delay-3 { animation-delay: 0.15s; opacity: 0; }
.delay-4 { animation-delay: 0.2s; opacity: 0; }

/* Select dropdown */
.select-wrap {
  position: relative;
}
.select-input {
  width: 100%; background: var(--surface2);
  border: 1.5px solid var(--border); border-radius: var(--radius-sm);
  padding: 14px 16px; font-size: 15px; font-family: var(--font);
  outline: none; color: var(--text); appearance: none;
  cursor: pointer;
}
.select-input:focus { border-color: var(--accent); }

/* scrollbar */
::-webkit-scrollbar { width: 4px; }
::-webkit-scrollbar-track { background: transparent; }
::-webkit-scrollbar-thumb { background: var(--surface3); border-radius: 4px; }

/* PWA hint */
.pwa-hint {
  background: var(--surface2); border-radius: var(--radius-sm);
  padding: 14px 16px; border: 1px solid var(--border);
  font-size: 13px; color: var(--text2); line-height: 1.5;
  margin-bottom: 20px;
}
.pwa-hint strong { color: var(--text); }
`;

// ─── Components ─────────────────────────────────────

function SetupScreen({ dispatch }) {
  const [step, setStep] = useState(0);
  const [balance, setBalance] = useState("");
  const [payday, setPayday] = useState("");
  const [payAmount, setPayAmount] = useState("");

  const submit = () => {
    if (!balance || !payday) return;
    dispatch({ type: "SETUP", balance: parseFloat(balance), nextPayday: payday, nextPayAmount: parseFloat(payAmount) || 0 });
  };

  return (
    <div className="setup-wrap">
      <div className="setup-logo animate-in">💰</div>
      <h1 className="setup-title animate-in delay-1">Pesa Plan</h1>
      <p className="setup-sub animate-in delay-2">Take control of your money. Track every shilling, plan until payday.</p>
      <div className="setup-card animate-in delay-3">
        {step === 0 && (
          <>
            <div className="field">
              <label className="field-label">What's your current balance?</label>
              <div className="money-wrap">
                <span className="money-prefix">KES</span>
                <input type="number" className="money-input" placeholder="0.00" value={balance} onChange={e => setBalance(e.target.value)} autoFocus />
              </div>
            </div>
            <button className="btn-primary" disabled={!balance} onClick={() => setStep(1)}>Continue →</button>
          </>
        )}
        {step === 1 && (
          <>
            <div className="field">
              <label className="field-label">When's your next payday?</label>
              <input type="date" className="text-input" value={payday} onChange={e => setPayday(e.target.value)} />
            </div>
            <div className="field">
              <label className="field-label">Expected pay amount</label>
              <div className="money-wrap">
                <span className="money-prefix">KES</span>
                <input type="number" className="money-input" placeholder="0.00" value={payAmount} onChange={e => setPayAmount(e.target.value)} />
              </div>
            </div>
            <button className="btn-primary" disabled={!payday} onClick={submit}>Start Tracking →</button>
            <button className="btn-ghost" onClick={() => setStep(0)} style={{marginTop:12,width:'100%',textAlign:'center'}}>← Back</button>
          </>
        )}
      </div>
      <p className="setup-footer animate-in delay-4">Your data stays on this device</p>
    </div>
  );
}

function TransactionItem({ expense, dispatch }) {
  const isIncome = expense.amount < 0;
  const cat = CATEGORIES.find(c => c.name === expense.category);
  const d = new Date(expense.date);
  const time = d.toLocaleDateString("en", { month: "short", day: "numeric" }) + " · " + d.toLocaleTimeString("en", { hour: "2-digit", minute: "2-digit" });

  return (
    <div className="tx-item">
      <div className="tx-icon" style={{ background: isIncome ? "rgba(74,222,128,0.12)" : (cat?.color || "#888") + "18" }}>
        {isIncome ? "💵" : cat?.icon || "📦"}
      </div>
      <div className="tx-info">
        <span className="tx-desc">{expense.description}</span>
        <span className="tx-date">{time}</span>
      </div>
      <div className="tx-right">
        <span className="tx-amount" style={{ color: isIncome ? "var(--accent)" : "var(--danger)" }}>
          {isIncome ? "+" : "−"} {fmt(Math.abs(expense.amount))}
        </span>
        <button className="tx-delete" onClick={() => dispatch({ type: "DELETE_EXPENSE", id: expense.id })}>✕</button>
      </div>
    </div>
  );
}

function Dashboard({ state, dispatch }) {
  const days = daysUntil(state.nextPayday);
  const daily = dailyBudget(state.balance, state.nextPayday);
  const todaySpent = state.expenses.filter(e => new Date(e.date).toDateString() === todayStr() && e.amount > 0).reduce((s, e) => s + e.amount, 0);
  const monthlyRecurring = recurringMonthly(state.recurringExpenses);

  const catTotals = {};
  state.expenses.forEach(e => { if (e.amount > 0) catTotals[e.category] = (catTotals[e.category] || 0) + e.amount; });
  const totalSpent = Object.values(catTotals).reduce((a, b) => a + b, 0);

  const balColor = state.balance < 0 ? "var(--danger)" : "var(--text)";
  const dailyColor = daily < 0 ? "var(--danger)" : daily < 500 ? "var(--warning)" : "var(--accent)";

  return (
    <div className="dash">
      <div className="dash-header">
        <span className="dash-brand">Pesa Plan</span>
        <div className="settings-icon" onClick={() => dispatch({ type: "SET_VIEW", view: "settings" })}>⚙️</div>
      </div>

      <div className="hero animate-in">
        <div className="hero-label">Available Balance</div>
        <div className="hero-amount" style={{ color: balColor }}>
          <span className="prefix">KES</span> <AnimNum value={state.balance} />
        </div>
        <div className="hero-chips">
          {days !== null && <span className="chip">📅 {days} day{days !== 1 ? "s" : ""} to payday</span>}
          {state.nextPayAmount > 0 && <span className="chip">💵 Next: KES {fmt(state.nextPayAmount)}</span>}
          {monthlyRecurring > 0 && <span className="chip">🔄 KES {fmt(monthlyRecurring)}/mo recurring</span>}
        </div>
      </div>

      <div className="stats-row animate-in delay-1">
        <div className="stat-card">
          <div className="stat-label">Daily Budget</div>
          <div className="stat-value" style={{ color: dailyColor }}>
            <AnimNum value={daily} prefix="" />
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Spent Today</div>
          <div className="stat-value" style={{ color: todaySpent > 0 ? "var(--danger)" : "var(--text3)" }}>
            <AnimNum value={todaySpent} prefix="" />
          </div>
        </div>
      </div>

      <div className="quick-actions animate-in delay-2">
        <button className="qa-btn qa-expense" onClick={() => dispatch({ type: "SET_VIEW", view: "addExpense" })}>
          <span style={{fontSize:18}}>−</span> Expense
        </button>
        <button className="qa-btn qa-income" onClick={() => dispatch({ type: "SET_VIEW", view: "addIncome" })}>
          <span style={{fontSize:18}}>+</span> Income
        </button>
        <button className="qa-btn qa-mpesa" onClick={() => dispatch({ type: "SET_VIEW", view: "mpesa" })}>
          📱 M-Pesa
        </button>
      </div>

      {totalSpent > 0 && (
        <div className="section animate-in delay-3">
          <h3 className="section-title" style={{marginBottom:12}}>Spending Breakdown</h3>
          <div className="cat-bar">
            {Object.entries(catTotals).sort((a,b)=>b[1]-a[1]).map(([cat, amt]) => {
              const c = CATEGORIES.find(x=>x.name===cat) || CATEGORIES[8];
              return <div key={cat} className="cat-seg" style={{width:`${Math.max(amt/totalSpent*100,3)}%`, background:c.color}} />;
            })}
          </div>
          <div className="cat-legend">
            {Object.entries(catTotals).sort((a,b)=>b[1]-a[1]).map(([cat, amt]) => {
              const c = CATEGORIES.find(x=>x.name===cat) || CATEGORIES[8];
              return (
                <div key={cat} className="cat-legend-item">
                  <span className="cat-dot" style={{background:c.color}} />
                  <span className="cat-name">{c.icon} {cat}</span>
                  <span className="cat-amt">KES {fmt(amt)}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="section animate-in delay-4">
        <div className="section-header">
          <h3 className="section-title">Recent Transactions</h3>
          {state.expenses.length > 5 && <button className="see-all" onClick={() => dispatch({ type: "SET_VIEW", view: "history" })}>See all →</button>}
        </div>
        {state.expenses.length === 0 ? (
          <div className="empty"><p className="empty-text">No transactions yet — add your first expense or paste an M-Pesa message!</p></div>
        ) : (
          <div className="tx-list">
            {state.expenses.slice(0, 5).map(e => <TransactionItem key={e.id} expense={e} dispatch={dispatch} />)}
          </div>
        )}
      </div>
    </div>
  );
}

function AddExpenseScreen({ dispatch }) {
  const [amount, setAmount] = useState("");
  const [desc, setDesc] = useState("");
  const [category, setCategory] = useState("Food & Drinks");

  return (
    <div className="form-page">
      <div className="form-header">
        <button className="btn-back" onClick={() => dispatch({ type: "SET_VIEW", view: "dashboard" })}>←</button>
        <h2 className="form-title">Add Expense</h2>
      </div>
      <div className="field">
        <label className="field-label">Amount</label>
        <div className="money-wrap"><span className="money-prefix">KES</span>
          <input type="number" className="money-input" placeholder="0.00" value={amount} onChange={e=>setAmount(e.target.value)} autoFocus /></div>
      </div>
      <div className="field">
        <label className="field-label">What was it for?</label>
        <input type="text" className="text-input" placeholder="e.g. Lunch at Java House" value={desc} onChange={e=>setDesc(e.target.value)} />
      </div>
      <div className="field">
        <label className="field-label">Category</label>
        <div className="cat-grid">
          {CATEGORIES.filter(c=>c.name!=="Savings").map(c => (
            <button key={c.name} className={`cat-btn ${category===c.name?"active":""}`} onClick={()=>setCategory(c.name)}>
              <span className="cat-btn-icon">{c.icon}</span>
              <span className="cat-btn-name">{c.name}</span>
            </button>
          ))}
        </div>
      </div>
      <button className="btn-primary" style={{background:"linear-gradient(135deg,#EF4444,#DC2626)"}} disabled={!amount||!desc} onClick={()=>dispatch({type:"ADD_EXPENSE",amount:parseFloat(amount),description:desc,category})}>Record Expense</button>
    </div>
  );
}

function AddIncomeScreen({ dispatch }) {
  const [amount, setAmount] = useState("");
  const [desc, setDesc] = useState("");

  return (
    <div className="form-page">
      <div className="form-header">
        <button className="btn-back" onClick={() => dispatch({ type: "SET_VIEW", view: "dashboard" })}>←</button>
        <h2 className="form-title">Add Income</h2>
      </div>
      <div className="field">
        <label className="field-label">Amount</label>
        <div className="money-wrap"><span className="money-prefix">KES</span>
          <input type="number" className="money-input" placeholder="0.00" value={amount} onChange={e=>setAmount(e.target.value)} autoFocus /></div>
      </div>
      <div className="field">
        <label className="field-label">Source</label>
        <input type="text" className="text-input" placeholder="e.g. Salary, Freelance, Side hustle" value={desc} onChange={e=>setDesc(e.target.value)} />
      </div>
      <button className="btn-primary" disabled={!amount||!desc} onClick={()=>dispatch({type:"ADD_INCOME",amount:parseFloat(amount),description:desc})}>Record Income</button>
    </div>
  );
}

function MpesaScreen({ dispatch }) {
  const [sms, setSms] = useState("");
  const [results, setResults] = useState(null);
  const [useBalance, setUseBalance] = useState(true);

  const parse = () => {
    const r = parseMpesaSMS(sms);
    setResults(r.length > 0 ? r : []);
  };

  const addAll = () => {
    if (!results || results.length === 0) return;
    dispatch({ type: "ADD_MPESA_TRANSACTIONS", transactions: results, useNewBalance: useBalance });
  };

  return (
    <div className="form-page">
      <div className="form-header">
        <button className="btn-back" onClick={() => dispatch({ type: "SET_VIEW", view: "dashboard" })}>←</button>
        <h2 className="form-title">M-Pesa Import</h2>
      </div>
      <div className="pwa-hint">
        <strong>How it works:</strong> Copy your M-Pesa SMS confirmation messages and paste them below. The app will automatically detect amounts, recipients, and transaction types.
      </div>
      <div className="field">
        <label className="field-label">Paste M-Pesa messages</label>
        <textarea className="mpesa-area" placeholder={"Paste one or more M-Pesa SMS messages here...\n\nExample:\nQK7A2BXYZ Confirmed. Ksh1,500.00 sent to JOHN DOE 0712XXXXXX on 12/3/26 at 1:05 AM. New M-PESA balance is Ksh5,230.00. Transaction cost, Ksh22.00."} value={sms} onChange={e=>setSms(e.target.value)} />
      </div>
      <button className="btn-secondary" style={{width:'100%',marginBottom:16}} onClick={parse} disabled={!sms.trim()}>Parse Messages</button>

      {results !== null && (
        <div className="mpesa-results">
          {results.length === 0 ? (
            <p style={{color:'var(--text3)',textAlign:'center',fontSize:14}}>No M-Pesa transactions detected. Check the format and try again.</p>
          ) : (
            <>
              <p style={{fontSize:13,color:'var(--text2)',marginBottom:12}}>Found {results.length} transaction{results.length!==1?"s":""}:</p>
              {results.map((tx, i) => (
                <div key={i} className="mpesa-tx">
                  <div style={{display:'flex',justifyContent:'space-between',alignItems:'center'}}>
                    <span style={{fontSize:14,fontWeight:600}}>{tx.description}</span>
                    <span style={{fontFamily:'var(--mono)',fontWeight:700,fontSize:14,color:tx.type==='income'?'var(--accent)':'var(--danger)'}}>
                      {tx.type==='income'?'+':'−'} KES {fmt(tx.amount)}
                    </span>
                  </div>
                  {tx.txCost && <div style={{fontSize:12,color:'var(--text3)',marginTop:4}}>Fee: KES {fmt(tx.txCost)}</div>}
                  {tx.newBalance !== undefined && <div style={{fontSize:12,color:'var(--text3)',marginTop:2}}>Balance after: KES {fmt(tx.newBalance)}</div>}
                </div>
              ))}
              {results.some(tx => tx.newBalance !== undefined) && (
                <label style={{display:'flex',alignItems:'center',gap:8,marginTop:14,fontSize:13,color:'var(--text2)',cursor:'pointer'}}>
                  <input type="checkbox" checked={useBalance} onChange={e=>setUseBalance(e.target.checked)} style={{accentColor:'var(--accent)'}} />
                  Update my balance to the M-Pesa balance
                </label>
              )}
              <button className="btn-primary" style={{marginTop:16}} onClick={addAll}>Add All Transactions</button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function RecurringScreen({ state, dispatch }) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [period, setPeriod] = useState("Monthly");
  const [category, setCategory] = useState("Bills & Utilities");

  const add = () => {
    if (!name || !amount) return;
    dispatch({ type: "ADD_RECURRING", data: { name, amount: parseFloat(amount), period, category } });
    setName(""); setAmount(""); setAdding(false);
  };

  return (
    <div className="form-page">
      <div className="form-header">
        <button className="btn-back" onClick={() => dispatch({ type: "SET_VIEW", view: "dashboard" })}>←</button>
        <h2 className="form-title">Recurring</h2>
      </div>
      <p style={{fontSize:13,color:'var(--text3)',marginBottom:16,lineHeight:1.5}}>Track your regular expenses like rent, subscriptions, and bills. These help calculate your real daily budget.</p>

      {state.recurringExpenses.length === 0 && !adding && (
        <div className="empty"><p className="empty-text">No recurring expenses yet</p></div>
      )}

      {state.recurringExpenses.map(r => {
        const cat = CATEGORIES.find(c=>c.name===r.category) || CATEGORIES[8];
        return (
          <div key={r.id} className="rec-item">
            <div className="rec-info">
              <div className="rec-name">{cat.icon} {r.name}</div>
              <div className="rec-detail">{r.period} · {r.category}</div>
            </div>
            <span className="rec-amount">KES {fmt(r.amount)}</span>
            <button className="tx-delete" style={{marginLeft:8}} onClick={()=>dispatch({type:"DELETE_RECURRING",id:r.id})}>✕</button>
          </div>
        );
      })}

      {adding ? (
        <div style={{marginTop:16,background:'var(--surface)',borderRadius:'var(--radius)',padding:18,border:'1px solid var(--border)'}}>
          <div className="field">
            <label className="field-label">Name</label>
            <input type="text" className="text-input" placeholder="e.g. Rent, Netflix, WiFi" value={name} onChange={e=>setName(e.target.value)} autoFocus />
          </div>
          <div className="field">
            <label className="field-label">Amount</label>
            <div className="money-wrap"><span className="money-prefix">KES</span>
              <input type="number" className="money-input" placeholder="0.00" value={amount} onChange={e=>setAmount(e.target.value)} /></div>
          </div>
          <div className="field">
            <label className="field-label">Frequency</label>
            <div style={{display:'flex',gap:8}}>
              {RECURRING_PERIODS.map(p => (
                <button key={p} className={`btn-secondary ${period===p?'':''}`} style={period===p?{borderColor:'var(--accent)',background:'rgba(74,222,128,0.08)'}:{}} onClick={()=>setPeriod(p)}>{p}</button>
              ))}
            </div>
          </div>
          <div className="field">
            <label className="field-label">Category</label>
            <select className="text-input select-input" value={category} onChange={e=>setCategory(e.target.value)}>
              {CATEGORIES.map(c => <option key={c.name} value={c.name}>{c.icon} {c.name}</option>)}
            </select>
          </div>
          <div style={{display:'flex',gap:8}}>
            <button className="btn-primary" style={{flex:1}} disabled={!name||!amount} onClick={add}>Add</button>
            <button className="btn-secondary" onClick={()=>setAdding(false)}>Cancel</button>
          </div>
        </div>
      ) : (
        <button className="btn-secondary" style={{width:'100%',marginTop:12}} onClick={()=>setAdding(true)}>+ Add Recurring Expense</button>
      )}

      {state.recurringExpenses.length > 0 && (
        <div style={{marginTop:20,padding:16,background:'var(--surface)',borderRadius:'var(--radius-sm)',border:'1px solid var(--border)'}}>
          <div style={{fontSize:12,color:'var(--text3)',fontWeight:600,textTransform:'uppercase',letterSpacing:'0.5px',marginBottom:6}}>Monthly Total</div>
          <div style={{fontFamily:'var(--mono)',fontSize:22,fontWeight:700,color:'var(--danger)'}}>KES {fmt(recurringMonthly(state.recurringExpenses))}</div>
        </div>
      )}
    </div>
  );
}

function SavingsScreen({ state, dispatch }) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [target, setTarget] = useState("");
  const [addingTo, setAddingTo] = useState(null);
  const [addAmt, setAddAmt] = useState("");

  const add = () => {
    if (!name || !target) return;
    dispatch({ type: "ADD_SAVINGS_GOAL", name, target: parseFloat(target) });
    setName(""); setTarget(""); setAdding(false);
  };

  const contribute = (id) => {
    if (!addAmt) return;
    dispatch({ type: "ADD_TO_SAVINGS", id, amount: parseFloat(addAmt) });
    setAddAmt(""); setAddingTo(null);
  };

  return (
    <div className="form-page">
      <div className="form-header">
        <button className="btn-back" onClick={() => dispatch({ type: "SET_VIEW", view: "dashboard" })}>←</button>
        <h2 className="form-title">Savings Goals</h2>
      </div>

      {state.savingsGoals.length === 0 && !adding && (
        <div className="empty"><p className="empty-text">Set a savings target and watch your progress grow</p></div>
      )}

      {state.savingsGoals.map(g => {
        const pct = Math.min((g.saved / g.target) * 100, 100);
        return (
          <div key={g.id} className="goal-card">
            <div className="goal-header">
              <span className="goal-name">🎯 {g.name}</span>
              <button className="tx-delete" onClick={()=>dispatch({type:"DELETE_SAVINGS_GOAL",id:g.id})}>✕</button>
            </div>
            <div className="goal-amounts">
              KES {fmt(g.saved)} <span style={{color:'var(--text3)'}}>of</span> KES {fmt(g.target)} <span style={{color:'var(--text3)'}}>({pct.toFixed(0)}%)</span>
            </div>
            <div className="goal-bar-track"><div className="goal-bar-fill" style={{width:`${pct}%`}} /></div>
            {addingTo === g.id ? (
              <div style={{display:'flex',gap:8}}>
                <div className="money-wrap" style={{flex:1}}>
                  <span className="money-prefix">KES</span>
                  <input type="number" className="money-input" style={{fontSize:16}} placeholder="0" value={addAmt} onChange={e=>setAddAmt(e.target.value)} autoFocus />
                </div>
                <button className="btn-secondary" onClick={()=>contribute(g.id)} disabled={!addAmt}>Save</button>
                <button className="btn-secondary" onClick={()=>setAddingTo(null)}>✕</button>
              </div>
            ) : (
              <button className="btn-secondary" style={{width:'100%'}} onClick={()=>setAddingTo(g.id)}>+ Add to savings</button>
            )}
          </div>
        );
      })}

      {adding ? (
        <div style={{marginTop:12,background:'var(--surface)',borderRadius:'var(--radius)',padding:18,border:'1px solid var(--border)'}}>
          <div className="field">
            <label className="field-label">Goal name</label>
            <input type="text" className="text-input" placeholder="e.g. New phone, Emergency fund, Trip" value={name} onChange={e=>setName(e.target.value)} autoFocus />
          </div>
          <div className="field">
            <label className="field-label">Target amount</label>
            <div className="money-wrap"><span className="money-prefix">KES</span>
              <input type="number" className="money-input" placeholder="0.00" value={target} onChange={e=>setTarget(e.target.value)} /></div>
          </div>
          <div style={{display:'flex',gap:8}}>
            <button className="btn-primary" style={{flex:1}} disabled={!name||!target} onClick={add}>Create Goal</button>
            <button className="btn-secondary" onClick={()=>setAdding(false)}>Cancel</button>
          </div>
        </div>
      ) : (
        <button className="btn-secondary" style={{width:'100%',marginTop:12}} onClick={()=>setAdding(true)}>+ New Savings Goal</button>
      )}
    </div>
  );
}

function HistoryScreen({ state, dispatch }) {
  const grouped = {};
  state.expenses.forEach(e => {
    const key = new Date(e.date).toLocaleDateString("en", { weekday: "long", month: "short", day: "numeric" });
    if (!grouped[key]) grouped[key] = [];
    grouped[key].push(e);
  });

  return (
    <div className="form-page">
      <div className="form-header">
        <button className="btn-back" onClick={() => dispatch({ type: "SET_VIEW", view: "dashboard" })}>←</button>
        <h2 className="form-title">All Transactions</h2>
      </div>
      {Object.entries(grouped).length === 0 ? (
        <div className="empty"><p className="empty-text">No transactions yet</p></div>
      ) : Object.entries(grouped).map(([date, items]) => (
        <div key={date} style={{marginBottom:20}}>
          <h4 style={{fontSize:12,fontWeight:600,color:'var(--text3)',textTransform:'uppercase',letterSpacing:'0.5px',marginBottom:8}}>{date}</h4>
          <div className="tx-list">{items.map(e => <TransactionItem key={e.id} expense={e} dispatch={dispatch} />)}</div>
        </div>
      ))}
    </div>
  );
}

function SettingsScreen({ state, dispatch }) {
  const [balance, setBalance] = useState(state.balance.toString());
  const [payday, setPayday] = useState(state.nextPayday);
  const [payAmount, setPayAmount] = useState(state.nextPayAmount.toString());

  return (
    <div className="form-page">
      <div className="form-header">
        <button className="btn-back" onClick={() => dispatch({ type: "SET_VIEW", view: "dashboard" })}>←</button>
        <h2 className="form-title">Settings</h2>
      </div>

      <div className="pwa-hint">
        <strong>📱 Add to Home Screen:</strong> In Safari, tap the Share button (□↑) then "Add to Home Screen". The app will work like a native app on your iPhone!
      </div>

      <div className="field">
        <label className="field-label">Correct balance</label>
        <div className="money-wrap"><span className="money-prefix">KES</span>
          <input type="number" className="money-input" value={balance} onChange={e=>setBalance(e.target.value)} /></div>
      </div>
      <div className="field">
        <label className="field-label">Next payday</label>
        <input type="date" className="text-input" value={payday} onChange={e=>setPayday(e.target.value)} />
      </div>
      <div className="field">
        <label className="field-label">Expected pay</label>
        <div className="money-wrap"><span className="money-prefix">KES</span>
          <input type="number" className="money-input" value={payAmount} onChange={e=>setPayAmount(e.target.value)} /></div>
      </div>
      <button className="btn-primary" onClick={()=>dispatch({type:"UPDATE_SETTINGS",balance:parseFloat(balance),nextPayday:payday,nextPayAmount:parseFloat(payAmount)||0})}>Save Changes</button>
      <button className="btn-danger" onClick={()=>{if(confirm("Reset everything? All data will be cleared."))dispatch({type:"RESET"})}}>Reset All Data</button>
    </div>
  );
}

// ─── Bottom Nav ─────────────────────────────────────
function BottomNav({ view, dispatch }) {
  const tabs = [
    { id: "dashboard", icon: "🏠", label: "Home" },
    { id: "recurring", icon: "🔄", label: "Recurring" },
    { id: "savings", icon: "🎯", label: "Savings" },
    { id: "history", icon: "📋", label: "History" },
  ];
  return (
    <div className="nav">
      {tabs.map(t => (
        <button key={t.id} className={`nav-btn ${view===t.id?"active":""}`} onClick={()=>dispatch({type:"SET_VIEW",view:t.id})}>
          <span className="nav-icon">{t.icon}</span>
          <span className="nav-label">{t.label}</span>
        </button>
      ))}
    </div>
  );
}

// ─── App ────────────────────────────────────────────
export default function PesaPlan() {
  const [state, dispatch] = usePersistentReducer();

  const views = {
    dashboard: <Dashboard state={state} dispatch={dispatch} />,
    addExpense: <AddExpenseScreen dispatch={dispatch} />,
    addIncome: <AddIncomeScreen dispatch={dispatch} />,
    mpesa: <MpesaScreen dispatch={dispatch} />,
    recurring: <RecurringScreen state={state} dispatch={dispatch} />,
    savings: <SavingsScreen state={state} dispatch={dispatch} />,
    history: <HistoryScreen state={state} dispatch={dispatch} />,
    settings: <SettingsScreen state={state} dispatch={dispatch} />,
  };

  return (
    <>
      <style>{CSS}</style>
      <div className="app-shell">
        {!state.setupDone ? (
          <SetupScreen dispatch={dispatch} />
        ) : (
          <>
            {views[state.view] || views.dashboard}
            <BottomNav view={state.view} dispatch={dispatch} />
          </>
        )}
      </div>
    </>
  );
}