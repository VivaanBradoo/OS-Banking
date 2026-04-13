const STORAGE_KEY = "axisledger_bank_v1";
const state = loadState();
let sessionUserId = state.currentUserId || null;

const authPanel = document.getElementById("authPanel");
const dashboard = document.getElementById("dashboard");
const authMessage = document.getElementById("authMessage");
const createAccountMessage = document.getElementById("createAccountMessage");
const transferMessage = document.getElementById("transferMessage");
const accountsList = document.getElementById("accountsList");
const totalAccounts = document.getElementById("totalAccounts");
const totalBalance = document.getElementById("totalBalance");
const welcomeName = document.getElementById("welcomeName");
const logBox = document.getElementById("logBox");
const signOutBtn = document.getElementById("signOutBtn");

const signInForm = document.getElementById("signinForm");
const signupForm = document.getElementById("signupForm");
const createBankAccountForm = document.getElementById("createBankAccountForm");
const transferForm = document.getElementById("transferForm");

const fromAccountSelect = document.getElementById("fromAccount");
const toAccountSelect = document.getElementById("toAccount");
const transferSubmitBtn = transferForm.querySelector('button[type="submit"]');

class Mutex {
  constructor(name) {
    this.name = name;
    this.queue = [];
    this.locked = false;
  }

  acquire() {
    return new Promise((resolve) => {
      const ticket = () => {
        this.locked = true;
        resolve(() => {
          this.locked = false;
          const next = this.queue.shift();
          if (next) next();
        });
      };

      if (!this.locked) {
        ticket();
      } else {
        this.queue.push(ticket);
      }
    });
  }
}

class BinarySemaphore {
  constructor(name) {
    this.name = name;
    this.available = 1;
    this.queue = [];
  }

  acquire() {
    return new Promise((resolve) => {
      const enter = () => {
        this.available = 0;
        resolve(() => {
          this.available = 1;
          const next = this.queue.shift();
          if (next) next();
        });
      };

      if (this.available === 1) {
        enter();
      } else {
        this.queue.push(enter);
      }
    });
  }
}

const lockTable = new Map();
const transferGate = new BinarySemaphore("transfer-gate");

document.querySelectorAll(".tab").forEach((tabBtn) => {
  tabBtn.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((btn) => btn.classList.remove("tab--active"));
    tabBtn.classList.add("tab--active");

    const tab = tabBtn.dataset.tab;
    if (tab === "signin") {
      signInForm.classList.add("form--active");
      signupForm.classList.remove("form--active");
    } else {
      signupForm.classList.add("form--active");
      signInForm.classList.remove("form--active");
    }
    showMessage(authMessage, "");
  });
});

signupForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const name = document.getElementById("signupName").value.trim();
  const email = document.getElementById("signupEmail").value.trim().toLowerCase();
  const password = document.getElementById("signupPassword").value;

  if (!name || !email || password.length < 6) {
    showMessage(authMessage, "Fill all fields correctly (password >= 6 chars).", "error");
    return;
  }
  if (state.users.some((user) => user.email === email)) {
    showMessage(authMessage, "An account with this email already exists.", "error");
    return;
  }

  const newUser = {
    id: randomId("usr"),
    name,
    email,
    passwordHash: hashText(password),
    bankAccounts: []
  };

  state.users.push(newUser);
  state.currentUserId = newUser.id;
  sessionUserId = newUser.id;
  persistState();
  signupForm.reset();
  showMessage(authMessage, "User account created and signed in.", "success");
  render();
});

signInForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const email = document.getElementById("signinEmail").value.trim().toLowerCase();
  const password = document.getElementById("signinPassword").value;

  const user = state.users.find((u) => u.email === email);
  if (!user || user.passwordHash !== hashText(password)) {
    showMessage(authMessage, "Invalid email or password.", "error");
    return;
  }

  state.currentUserId = user.id;
  sessionUserId = user.id;
  persistState();
  signInForm.reset();
  showMessage(authMessage, "Sign in successful.", "success");
  render();
});

signOutBtn.addEventListener("click", () => {
  state.currentUserId = null;
  sessionUserId = null;
  persistState();
  render();
});

createBankAccountForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const user = getCurrentUser();
  if (!user) return;

  const label = document.getElementById("accountLabel").value.trim();
  const type = document.getElementById("accountType").value;
  const initialBalanceValue = Number(document.getElementById("initialBalance").value);

  if (!label || Number.isNaN(initialBalanceValue) || initialBalanceValue < 0) {
    showMessage(createAccountMessage, "Enter valid account info.", "error");
    return;
  }

  const newAccount = {
    id: randomId("acc"),
    number: generateAccountNumber(),
    label,
    type,
    balance: round2(initialBalanceValue)
  };

  user.bankAccounts.push(newAccount);
  persistState();
  createBankAccountForm.reset();
  document.getElementById("initialBalance").value = "0";
  showMessage(createAccountMessage, `Bank account ${newAccount.number} opened.`, "success");
  render();
});

transferForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const fromId = fromAccountSelect.value;
  const toId = toAccountSelect.value;
  const amount = Number(document.getElementById("transferAmount").value);

  if (!fromId || !toId) {
    showMessage(transferMessage, "Choose both source and destination accounts.", "error");
    return;
  }
  if (fromId === toId) {
    showMessage(transferMessage, "Source and destination accounts must differ.", "error");
    return;
  }
  if (Number.isNaN(amount) || amount <= 0) {
    showMessage(transferMessage, "Amount must be positive.", "error");
    return;
  }

  const transferId = randomId("txn");
  const result = await performTransferWithLocks({
    transferId,
    fromAccountId: fromId,
    toAccountId: toId,
    amount
  });

  if (result.ok) {
    showMessage(transferMessage, `Transfer successful (${transferId}).`, "success");
    transferForm.reset();
  } else {
    showMessage(transferMessage, `${result.error} (${transferId})`, "error");
  }
  render();
});

document.getElementById("demoConcurrentBtn").addEventListener("click", async () => {
  const user = getCurrentUser();
  if (!user || user.bankAccounts.length < 2) {
    showMessage(transferMessage, "Create at least two bank accounts first.", "error");
    return;
  }

  const [a1, a2] = user.bankAccounts;
  clearLog();
  showMessage(transferMessage, "Running concurrent transfer demo. Check lock log.", "success");

  await Promise.all([
    performTransferWithLocks({
      transferId: randomId("demo"),
      fromAccountId: a1.id,
      toAccountId: a2.id,
      amount: 20.0
    }),
    performTransferWithLocks({
      transferId: randomId("demo"),
      fromAccountId: a2.id,
      toAccountId: a1.id,
      amount: 15.0
    })
  ]);
  render();
});

async function performTransferWithLocks({ transferId, fromAccountId, toAccountId, amount }) {
  logLine(`${transferId}: waiting for binary semaphore`);
  const semaphoreRelease = await transferGate.acquire();
  logLine(`${transferId}: entered transfer critical section`);

  const [firstLockId, secondLockId] = [fromAccountId, toAccountId].sort();
  const firstLock = getMutex(firstLockId);
  const secondLock = getMutex(secondLockId);

  const releaseFirst = await firstLock.acquire();
  logLine(`${transferId}: mutex locked account ${firstLockId}`);

  const releaseSecond = await secondLock.acquire();
  logLine(`${transferId}: mutex locked account ${secondLockId}`);

  try {
    await pause(400);
    const fromAccount = findAccountById(fromAccountId);
    const toAccount = findAccountById(toAccountId);

    if (!fromAccount || !toAccount) {
      return { ok: false, error: "Account not found" };
    }
    if (fromAccount.balance < amount) {
      return { ok: false, error: "Insufficient balance" };
    }

    fromAccount.balance = round2(fromAccount.balance - amount);
    toAccount.balance = round2(toAccount.balance + amount);
    persistState();
    logLine(`${transferId}: moved $${amount.toFixed(2)} from ${fromAccount.number} to ${toAccount.number}`);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: "Unexpected transfer error" };
  } finally {
    releaseSecond();
    releaseFirst();
    semaphoreRelease();
    logLine(`${transferId}: released mutexes + semaphore`);
  }
}

function getMutex(key) {
  if (!lockTable.has(key)) {
    lockTable.set(key, new Mutex(`mutex-${key}`));
  }
  return lockTable.get(key);
}

function render() {
  const user = getCurrentUser();
  const signedIn = Boolean(user);

  authPanel.classList.toggle("hidden", signedIn);
  dashboard.classList.toggle("hidden", !signedIn);
  signOutBtn.classList.toggle("hidden", !signedIn);

  if (!user) return;

  welcomeName.textContent = user.name;
  const accounts = user.bankAccounts || [];
  totalAccounts.textContent = String(accounts.length);
  totalBalance.textContent = toMoney(accounts.reduce((sum, account) => sum + account.balance, 0));

  accountsList.innerHTML = "";
  if (accounts.length === 0) {
    accountsList.innerHTML = '<p class="panel-note">No bank accounts yet. Create your first one above.</p>';
  } else {
    accounts.forEach((account) => {
      const card = document.createElement("article");
      card.className = "account-card";
      card.innerHTML = `
        <h4>${sanitize(account.label)}</h4>
        <p>${sanitize(account.type)} - ${account.number}</p>
        <p>ID: ${account.id}</p>
        <div class="account-balance">${toMoney(account.balance)}</div>
      `;
      accountsList.appendChild(card);
    });
  }

  populateTransferSelect(accounts);
}

function populateTransferSelect(accounts) {
  fromAccountSelect.innerHTML = "";
  toAccountSelect.innerHTML = "";

  accounts.forEach((account) => {
    const optionA = document.createElement("option");
    optionA.value = account.id;
    optionA.textContent = `${account.label} (${account.number})`;
    fromAccountSelect.appendChild(optionA);

    const optionB = document.createElement("option");
    optionB.value = account.id;
    optionB.textContent = `${account.label} (${account.number})`;
    toAccountSelect.appendChild(optionB);
  });

  const hasEnoughAccounts = accounts.length >= 2;
  fromAccountSelect.disabled = !hasEnoughAccounts;
  toAccountSelect.disabled = !hasEnoughAccounts;
  transferSubmitBtn.disabled = !hasEnoughAccounts;

  if (!hasEnoughAccounts) {
    showMessage(transferMessage, "Create at least two bank accounts to transfer funds.", "error");
    return;
  }

  if (accounts.length > 1) {
    toAccountSelect.selectedIndex = 1;
  }
}

function getCurrentUser() {
  return state.users.find((user) => user.id === sessionUserId);
}

function findAccountById(accountId) {
  for (const user of state.users) {
    const found = user.bankAccounts.find((account) => account.id === accountId);
    if (found) return found;
  }
  return null;
}

function generateAccountNumber() {
  const allAccounts = state.users.flatMap((user) => user.bankAccounts);
  let number = "";
  do {
    number = "AX" + Math.floor(10000000 + Math.random() * 89999999);
  } while (allAccounts.some((acc) => acc.number === number));
  return number;
}

function loadState() {
  try {
    const data = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (data && Array.isArray(data.users)) {
      return data;
    }
  } catch (error) {
    return { users: [], currentUserId: null };
  }
  return { users: [], currentUserId: null };
}

function persistState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function hashText(text) {
  return btoa(unescape(encodeURIComponent(text)));
}

function showMessage(target, text, type = "") {
  target.textContent = text;
  target.className = "message";
  if (type) target.classList.add(type);
}

function toMoney(value) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(value);
}

function logLine(text) {
  const line = document.createElement("p");
  line.className = "log-line";
  line.textContent = `[${new Date().toLocaleTimeString()}] ${text}`;
  logBox.prepend(line);
}

function clearLog() {
  logBox.innerHTML = "";
}

function randomId(prefix) {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

function round2(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function sanitize(text) {
  const div = document.createElement("div");
  div.textContent = String(text);
  return div.innerHTML;
}

function pause(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

render();
