const session = {
  get(key) {
    const value = sessionStorage.getItem(key);
    if (value !== null) return value;
    const legacy = localStorage.getItem(key);
    if (legacy !== null) {
      sessionStorage.setItem(key, legacy);
      localStorage.removeItem(key);
      return legacy;
    }
    return null;
  },
  set(key, value) {
    sessionStorage.setItem(key, value);
    localStorage.removeItem(key);
  },
  remove(key) {
    sessionStorage.removeItem(key);
    localStorage.removeItem(key);
  }
};

const state = {
  mode: 'signin',
  token: session.get('token') ?? null,
  user: (() => {
    try {
      return JSON.parse(session.get('user') ?? 'null');
    } catch (error) {
      return null;
    }
  })()
};

const elements = {
  authSection: document.getElementById('auth-section'),
  lobbySection: document.getElementById('lobby-section'),
  authForm: document.getElementById('auth-form'),
  authTitle: document.getElementById('auth-title'),
  authSubtitle: document.getElementById('auth-subtitle'),
  authError: document.getElementById('auth-error'),
  username: document.getElementById('username'),
  password: document.getElementById('password'),
  switchMode: document.getElementById('switch-mode'),
  userInfo: document.getElementById('user-info'),
  logoutBtn: document.getElementById('logout-btn'),
  createGameBtn: document.getElementById('create-game-btn'),
  joinGameBtn: document.getElementById('join-game-btn'),
  joinCodeInput: document.getElementById('join-code'),
  lobbyMessage: document.getElementById('lobby-message'),
  leaderboard: document.getElementById('leaderboard'),
  history: document.getElementById('history'),
  playerSummary: document.getElementById('player-summary')
};

const API = {
  async request(path, options = {}) {
    const headers = options.headers ?? {};
    if (state.token) {
      headers.Authorization = `Bearer ${state.token}`;
    }
    if (options.body && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }
    const response = await fetch(path, { ...options, headers });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const message = data?.message ?? 'Request failed';
      throw new Error(message);
    }
    return data;
  },
  signup(credentials) {
    return this.request('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify(credentials)
    });
  },
  login(credentials) {
    return this.request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(credentials)
    });
  },
  logout() {
    return this.request('/api/auth/logout', { method: 'POST' });
  },
  me() {
    return this.request('/api/auth/me');
  },
  leaderboard() {
    return this.request('/api/leaderboard');
  },
  history() {
    return this.request('/api/history');
  },
  createMatch() {
    return this.request('/api/matches', { method: 'POST' });
  },
  joinMatch(code) {
    return this.request('/api/matches/join', {
      method: 'POST',
      body: JSON.stringify({ code })
    });
  }
};

const saveSession = (token, user) => {
  state.token = token;
  state.user = user;
  session.set('token', token);
  session.set('user', JSON.stringify(user));
};

const clearSession = () => {
  state.token = null;
  state.user = null;
  session.remove('token');
  session.remove('user');
};

const setAuthMode = (mode) => {
  state.mode = mode;
  elements.authTitle.textContent = mode === 'signin' ? 'Sign In' : 'Sign Up';
  if (elements.authSubtitle) {
    elements.authSubtitle.textContent =
      mode === 'signin'
        ? 'Welcome back! Continue to your next match.'
        : 'Create an account to challenge friends and climb the rankings.';
  }
  elements.switchMode.textContent =
    mode === 'signin'
      ? 'Need an account? Sign up'
      : 'Already registered? Sign in';
};

const updateUserInfo = () => {
  if (!state.user) {
    elements.userInfo.classList.add('hidden');
    elements.userInfo.innerHTML = '';
    elements.userInfo.classList.remove('user-chip');
    elements.logoutBtn.classList.add('hidden');
    renderPlayerSummary();
    return;
  }
  elements.userInfo.classList.remove('hidden');
  elements.userInfo.classList.add('user-chip');
  elements.userInfo.innerHTML = `
    <span>Signed in as <strong>${state.user.username}</strong></span>
    <span>Record: W${state.user.stats.wins} \u00B7 L${state.user.stats.losses} \u00B7 D${state.user.stats.draws}</span>
  `;
  elements.logoutBtn.classList.remove('hidden');
  renderPlayerSummary();
};

const renderPlayerSummary = () => {
  if (!elements.playerSummary) return;
  if (!state.user) {
    elements.playerSummary.innerHTML = `
      <div class="summary-tile">
        <span class="summary-label">Status</span>
        <span class="summary-value">Offline</span>
      </div>
    `;
    return;
  }
  const { wins, losses, draws } = state.user.stats;
  const total = wins + losses + draws;
  const winRate = total > 0 ? Math.round((wins / total) * 100) : 0;
  elements.playerSummary.innerHTML = `
    <div class="summary-tile">
      <span class="summary-label">Games played</span>
      <span class="summary-value">${total}</span>
    </div>
    <div class="summary-tile">
      <span class="summary-label">Wins</span>
      <span class="summary-value">${wins}</span>
    </div>
    <div class="summary-tile">
      <span class="summary-label">Losses</span>
      <span class="summary-value">${losses}</span>
    </div>
    <div class="summary-tile">
      <span class="summary-label">Draws</span>
      <span class="summary-value">${draws}</span>
    </div>
    <div class="summary-tile">
      <span class="summary-label">Win rate</span>
      <span class="summary-value">${winRate}%</span>
    </div>
  `;
};

const showAuth = () => {
  elements.authSection.classList.remove('hidden');
  elements.lobbySection.classList.add('hidden');
};

const showLobby = () => {
  elements.authSection.classList.add('hidden');
  elements.lobbySection.classList.remove('hidden');
  elements.lobbyMessage.textContent = '';
};

const renderLeaderboard = (rows) => {
  elements.leaderboard.innerHTML = '';
  rows.forEach((row, index) => {
    const li = document.createElement('li');
    const isYou = state.user?.username === row.username;
    li.textContent = `${index + 1}. ${row.username} - ${row.score} pts (W${row.wins} L${row.losses} D${row.draws})`;
    if (isYou) {
      li.classList.add('you');
    }
    elements.leaderboard.appendChild(li);
  });
};

const renderHistory = (matches) => {
  elements.history.innerHTML = '';
  matches
    .slice(-10)
    .reverse()
    .forEach((match) => {
      const li = document.createElement('li');
      const winner =
        match.outcome?.winner === 'red'
          ? match.players.red?.username
          : match.outcome?.winner === 'black'
          ? match.players.black?.username
          : 'Draw';
      const redName = match.players.red?.username ?? 'Open seat';
      const blackName = match.players.black?.username ?? 'Open seat';
      li.textContent = `[${match.code}] ${redName} vs ${blackName} - ${winner}`;
      elements.history.appendChild(li);
    });
};

const handleAuthSubmit = async (event) => {
  event.preventDefault();
  elements.authError.textContent = '';
  const credentials = {
    username: elements.username.value.trim(),
    password: elements.password.value
  };
  if (!credentials.username || !credentials.password) {
    elements.authError.textContent = 'Enter both username and password.';
    return;
  }

  try {
    const action =
      state.mode === 'signin'
        ? API.login(credentials)
        : API.signup(credentials);
    const data = await action;
    saveSession(data.token, data.user);
    updateUserInfo();
    setAuthMode('signin');
    showLobby();
    elements.username.value = '';
    elements.password.value = '';
    await loadDashboard();
  } catch (error) {
    elements.authError.textContent = error.message;
  }
};

const handleCreateGame = async () => {
  if (!state.token) {
    elements.lobbyMessage.textContent = 'Sign in first to create a game.';
    return;
  }
  elements.lobbyMessage.textContent = 'Creating game...';
  try {
    const { match } = await API.createMatch();
    window.location.href = `/game.html?code=${match.code}`;
  } catch (error) {
    elements.lobbyMessage.textContent = error.message;
  }
};

const handleJoinGame = async () => {
  if (!state.token) {
    elements.lobbyMessage.textContent = 'Sign in first to join a game.';
    return;
  }
  const code = elements.joinCodeInput.value.trim().toUpperCase();
  if (!code) {
    elements.lobbyMessage.textContent = 'Enter the six-letter match code.';
    return;
  }
  elements.lobbyMessage.textContent = 'Joining match...';
  try {
    const { match } = await API.joinMatch(code);
    window.location.href = `/game.html?code=${match.code}`;
  } catch (error) {
    elements.lobbyMessage.textContent = error.message;
  }
};

const handleLogout = async () => {
  try {
    await API.logout();
  } catch (error) {
    console.warn('Logout failed', error);
  }
  clearSession();
  updateUserInfo();
  showAuth();
};

const loadDashboard = async () => {
  if (!state.token) return;
  try {
    const [leaderboard, history] = await Promise.all([
      API.leaderboard(),
      API.history()
    ]);
    renderLeaderboard(leaderboard.leaderboard);
    renderHistory(history.matches);
  } catch (error) {
    console.error('Failed to load dashboard data', error);
  }
};

const bootstrapSession = async () => {
  if (!state.token) {
    showAuth();
    return;
  }
  try {
    const data = await API.me();
    saveSession(state.token, data.user);
    updateUserInfo();
    showLobby();
    await loadDashboard();
  } catch (error) {
    console.warn('Session validation failed', error);
    clearSession();
    updateUserInfo();
    showAuth();
  }
};

const init = () => {
  setAuthMode('signin');
  elements.authForm.addEventListener('submit', handleAuthSubmit);
  elements.switchMode.addEventListener('click', () => {
    setAuthMode(state.mode === 'signin' ? 'signup' : 'signin');
  });
  elements.createGameBtn.addEventListener('click', handleCreateGame);
  elements.joinGameBtn.addEventListener('click', handleJoinGame);
  elements.logoutBtn.addEventListener('click', handleLogout);
  updateUserInfo();
  bootstrapSession();
};

init();

