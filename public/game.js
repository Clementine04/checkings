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
  token: session.get('token') ?? null,
  user: (() => {
    try {
      return JSON.parse(session.get('user') ?? 'null');
    } catch (error) {
      return null;
    }
  })(),
  socket: null,
  code:
    new URLSearchParams(window.location.search)
      .get('code')
      ?.toUpperCase() ?? null,
  match: null,
  selection: null,
  highlightTargets: new Map(),
  moveLookup: new Map(),
  pendingMove: false,
  lastMove: null,
  highlightTimers: [],
  awaitingLeave: false,
  leaveTimeout: null,
  audio: {
    startPlayedFor: null,
    resultPlayedFor: null
  }
};

const elements = {
  userChip: document.getElementById('user-chip'),
  leaveBtn: document.getElementById('leave-btn'),
  matchCode: document.getElementById('match-code'),
  copyCodeBtn: document.getElementById('copy-code-btn'),
  turnIndicator: document.getElementById('turn-indicator'),
  checkerboard: document.getElementById('checkerboard'),
  scoreboard: document.getElementById('scoreboard'),
  players: document.getElementById('players'),
  movesList: document.getElementById('moves-list'),
  moveCount: document.getElementById('move-count'),
  gameMessage: document.getElementById('game-message'),
  gameStatus: document.getElementById('game-status'),
  leaveModal: document.getElementById('leave-modal'),
  confirmLeaveBtn: document.getElementById('confirm-leave-btn'),
  cancelLeaveBtn: document.getElementById('cancel-leave-btn')
};

const soundPath = (...segments) =>
  `/sounds/${segments.map((segment) => encodeURIComponent(segment)).join('/')}`;

const createAudio = (path, volume = 1) => {
  const audio = new Audio(path);
  audio.preload = 'auto';
  audio.volume = volume;
  return audio;
};

const sounds = {
  moveSelf: createAudio(soundPath('move-self.mp3'), 0.7),
  startPool: [
    createAudio(
      soundPath('start sounds', 'gong-sound-mortal-kombat-x.mp3'),
      0.85
    ),
    createAudio(
      soundPath(
        'start sounds',
        'the-fight-began-quotfightquot-voice-of-the-announcer-quotfightquot-from-mortal-kombat.mp3'
      ),
      0.9
    ),
    createAudio(
      soundPath(
        'start sounds',
        'the-sound-of-the-host-quotround-1quot-in-mortal-kombat.mp3'
      ),
      0.9
    )
  ],
  win: createAudio(
    soundPath(
      'winning sound',
      'flawless-victory-flowers-victory-sound-from-mortal-kombat.mp3'
    ),
    0.95
  ),
  lose: createAudio(
    soundPath(
      'losing sound',
      'music-in-the-game-on-dandy-quottanchikiquot-when-lost.mp3'
    ),
    0.85
  )
};

const playAudioInstance = (prototype) => {
  if (!prototype) return;
  const instance = prototype.cloneNode(true);
  instance.volume = prototype.volume;
  instance.playbackRate = prototype.playbackRate;
  instance.currentTime = 0;
  const playPromise = instance.play?.();
  if (playPromise && typeof playPromise.catch === 'function') {
    playPromise.catch(() => {});
  }
};

const playMoveSounds = (segments, totalDuration) => {
  if (!segments || segments <= 0) return;
  const interval = Math.max(120, totalDuration / Math.max(segments, 1));
  for (let i = 0; i < segments; i += 1) {
    const delay = i * interval;
    if (delay === 0) {
      playAudioInstance(sounds.moveSelf);
    } else {
      setTimeout(() => playAudioInstance(sounds.moveSelf), delay);
    }
  }
};

const getRandomItem = (list) => {
  if (!Array.isArray(list) || list.length === 0) return null;
  const index = Math.floor(Math.random() * list.length);
  return list[index];
};

const playResultSound = (type, matchCode, { force = false } = {}) => {
  if (!matchCode) return;
  if (!force && state.audio.resultPlayedFor === matchCode) return;
  const audio =
    type === 'win'
      ? sounds.win
      : type === 'lose'
      ? sounds.lose
      : null;
  if (!audio) return;
  playAudioInstance(audio);
  state.audio.resultPlayedFor = matchCode;
};

const handleMatchAudio = (previousMatch, nextMatch) => {
  if (!nextMatch) return;
  const matchCode = nextMatch.code ?? null;
  if (!matchCode) return;

  if (nextMatch.status !== 'active' && state.audio.startPlayedFor === matchCode) {
    state.audio.startPlayedFor = null;
  }

  if (
    nextMatch.status === 'active' &&
    state.audio.startPlayedFor !== matchCode
  ) {
    const choice = getRandomItem(sounds.startPool);
    if (choice) {
      playAudioInstance(choice);
      state.audio.startPlayedFor = matchCode;
    }
  }

  const outcome = nextMatch.outcome ?? null;
  if (
    outcome?.status === 'finished' &&
    nextMatch.youAre &&
    state.audio.resultPlayedFor !== matchCode
  ) {
    if (outcome.winner === nextMatch.youAre) {
      playResultSound('win', matchCode, { force: true });
    } else if (outcome.winner && outcome.winner !== nextMatch.youAre) {
      playResultSound('lose', matchCode, { force: true });
    } else if (outcome.winner === null) {
      state.audio.resultPlayedFor = matchCode;
    }
  }

  if (!outcome || outcome.status !== 'finished') {
    if (state.audio.resultPlayedFor === matchCode) {
      state.audio.resultPlayedFor = null;
    }
  }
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
  me() {
    return this.request('/api/auth/me');
  },
  joinMatch(code) {
    return this.request('/api/matches/join', {
      method: 'POST',
      body: JSON.stringify({ code })
    });
  },
  getMatch(code) {
    return this.request(`/api/matches/${code}`);
  }
};

const saveUser = (user) => {
  state.user = user;
  session.set('user', JSON.stringify(user));
};

const getPlayerMoves = () => {
  if (!state.match || !state.match.youAre) return [];
  if (Array.isArray(state.match.availableMoves) && state.match.availableMoves.length > 0) {
    return state.match.availableMoves;
  }
  const all = state.match?.allAvailableMoves ?? {};
  return all[state.match.youAre] ?? [];
};

const toDisplayCoordinates = (row, col) => {
  if (state.match?.youAre === 'black') {
    return { row: 7 - row, col: 7 - col };
  }
  return { row, col };
};

const clearHighlightTimers = () => {
  state.highlightTimers.forEach((id) => clearTimeout(id));
  state.highlightTimers = [];
};

const highlightCapturedSquares = (captured) => {
  if (!captured || captured.length === 0 || !elements.checkerboard) return;
  clearHighlightTimers();
  captured.forEach(({ row, col }) => {
    const square = elements.checkerboard.querySelector(
      `.square[data-row="${row}"][data-col="${col}"]`
    );
    if (square) {
      square.classList.add('capture-flash');
      const timer = setTimeout(() => {
        square.classList.remove('capture-flash');
      }, 450);
      state.highlightTimers.push(timer);
    }
  });
};

const showLeaveModal = () => {
  elements.leaveModal?.classList.remove('hidden');
};

const hideLeaveModal = () => {
  elements.leaveModal?.classList.add('hidden');
};

const performLeave = () => {
  if (state.awaitingLeave) return;
  hideLeaveModal();
  if (!state.socket || !state.code) {
    window.location.href = '/';
    return;
  }
  state.awaitingLeave = true;
  state.pendingMove = false;
  setGameMessage('Leaving match...', 'info');
  if (state.match?.status === 'active' && state.match?.code) {
    playResultSound('lose', state.match.code, { force: true });
  }
  state.socket.emit('leave-room', { code: state.code });
  state.leaveTimeout = setTimeout(() => {
    window.location.href = '/';
  }, 2000);
};

const handleDocumentKeyDown = (event) => {
  if (
    event.key === 'Escape' &&
    !elements.leaveModal?.classList.contains('hidden')
  ) {
    hideLeaveModal();
  }
};

const setGameMessage = (message = '', type = 'info') => {
  if (!elements.gameMessage) return;
  elements.gameMessage.textContent = message ?? '';
  elements.gameMessage.classList.remove('error', 'success');
  if (!message) return;
  if (type === 'error') {
    elements.gameMessage.classList.add('error');
  } else if (type === 'success') {
    elements.gameMessage.classList.add('success');
  }
};

const renderUserChip = () => {
  if (!state.user) {
    elements.userChip.textContent = '';
    return;
  }
  const { wins, losses, draws } = state.user.stats;
  elements.userChip.innerHTML = `
    <span class="chip-name">${state.user.username}</span>
    <span class="chip-record">W${wins} \u00B7 L${losses} \u00B7 D${draws}</span>
  `;
};

const renderGameStatus = () => {
  if (!elements.gameStatus || !state.match) return;
  if (state.match.status === 'waiting') {
    elements.gameStatus.textContent = 'Waiting for another player to join.';
    return;
  }
  if (state.match.status === 'active') {
    elements.gameStatus.textContent = `Live match \u00B7 ${state.match.turn.toUpperCase()} to move`;
    return;
  }
  if (state.match.outcome?.reason === 'forfeit') {
    const winner = state.match.outcome.winner
      ? state.match.outcome.winner.toUpperCase()
      : 'Match';
    elements.gameStatus.textContent = `${winner} wins by forfeit`;
    return;
  }
  if (state.match.outcome?.winner === 'red') {
    elements.gameStatus.textContent = 'Match finished \u00B7 Red wins';
  } else if (state.match.outcome?.winner === 'black') {
    elements.gameStatus.textContent = 'Match finished \u00B7 Black wins';
  } else {
    elements.gameStatus.textContent = 'Match finished \u00B7 Draw';
  }
};

const renderTurnIndicator = () => {
  if (!elements.turnIndicator || !state.match) return;
  elements.turnIndicator.classList.add('waiting');
  if (!state.match.youAre) {
    elements.turnIndicator.textContent =
      state.match.status === 'waiting' ? 'Waiting for players' : 'Spectating';
    return;
  }
  if (state.match.turn === state.match.youAre) {
    const moves = getPlayerMoves();
    elements.turnIndicator.textContent =
      moves.length > 0 ? 'Your turn' : 'No legal moves';
    elements.turnIndicator.classList.remove('waiting');
  } else {
    elements.turnIndicator.textContent = `Waiting for ${state.match.turn}`;
  }
};

const buildMoveLookup = () => {
  state.moveLookup = new Map();
  const moves = getPlayerMoves();
  for (const move of moves) {
    const key = `${move.start.row}-${move.start.col}`;
    if (!state.moveLookup.has(key)) {
      state.moveLookup.set(key, []);
    }
    state.moveLookup.get(key).push(move);
  }
};

const animateMove = (move) => {
  if (!move || !elements.checkerboard) return;
  const boardEl = elements.checkerboard;
  const rect = boardEl.getBoundingClientRect();
  const cellSize = rect.width / 8;
  const pieceSize = cellSize * 0.72;
  const path = [move.start, ...move.path];
  if (!path.length) return;

  const overlay = document.createElement('div');
  overlay.classList.add('piece', 'moving-piece', move.playerColor);
  overlay.style.width = `${pieceSize}px`;
  overlay.style.height = `${pieceSize}px`;
  const finalCoord = path[path.length - 1];
  const finalPieceCode =
    state.match?.board?.[finalCoord.row]?.[finalCoord.col] ?? null;
  const isKing =
    move.promoted ||
    (typeof finalPieceCode === 'string' &&
      finalPieceCode === finalPieceCode.toUpperCase());
  if (isKing) {
    overlay.classList.add('king');
  }
  boardEl.appendChild(overlay);

  const keyframes = path.map(({ row, col }) => {
    const display = toDisplayCoordinates(row, col);
    const top = display.row * cellSize + (cellSize - pieceSize) / 2;
    const left = display.col * cellSize + (cellSize - pieceSize) / 2;
    return {
      top: `${top}px`,
      left: `${left}px`
    };
  });

  overlay.style.top = keyframes[0].top;
  overlay.style.left = keyframes[0].left;

  const finalSquare = boardEl.querySelector(
    `.square[data-row="${finalCoord.row}"][data-col="${finalCoord.col}"]`
  );
  const finalPieceEl = finalSquare?.querySelector('.piece');
  if (finalPieceEl) {
    finalPieceEl.style.opacity = '0';
  }

  const segmentCount = Math.max(0, keyframes.length - 1);
  const animationDuration = Math.max(250, segmentCount * 250);
  if (segmentCount > 0) {
    playMoveSounds(segmentCount, animationDuration);
  }

  const animation = overlay.animate(keyframes, {
    duration: animationDuration,
    easing: 'ease-in-out',
    fill: 'forwards'
  });

  const finalize = () => {
    overlay.remove();
    if (finalPieceEl) {
      finalPieceEl.style.opacity = '';
      finalPieceEl.classList.add('pop-in');
      setTimeout(() => finalPieceEl.classList.remove('pop-in'), 280);
    }
    state.pendingMove = false;
    highlightCapturedSquares(move.captured ?? []);
  };

  animation.onfinish = finalize;
  animation.oncancel = finalize;
};

const resetSelection = () => {
  state.selection = null;
  state.highlightTargets.clear();
};

const highlightMovesForSelection = (row, col) => {
  resetSelection();
  state.selection = { row, col };
  const key = `${row}-${col}`;
  if (!state.moveLookup.has(key)) return;
  const moves = state.moveLookup.get(key);
  for (const move of moves) {
    const finalStep = move.path[move.path.length - 1];
    const keyStep = `${finalStep.row}-${finalStep.col}`;
    if (!state.highlightTargets.has(keyStep)) {
      state.highlightTargets.set(keyStep, { moves: [], capture: false });
    }
    const entry = state.highlightTargets.get(keyStep);
    entry.moves.push(move);
    entry.capture =
      entry.capture || Boolean(move.captures?.length || move.isCapture);
  }
};

const tryMove = (row, col) => {
  if (!state.match || !state.socket) return;
  if (state.pendingMove) return;
  const key = `${row}-${col}`;
  if (!state.highlightTargets.has(key)) return;
  const entry = state.highlightTargets.get(key);
  if (!entry || entry.moves.length === 0) return;
  const move = entry.moves[0];
  state.pendingMove = true;
  state.socket.emit('make-move', {
    code: state.code,
    move
  });
  resetSelection();
};

const handleSquareClick = (event) => {
  if (!state.match || state.match.turn !== state.match.youAre) return;
  if (state.pendingMove) return;
  const row = Number(event.currentTarget.dataset.row);
  const col = Number(event.currentTarget.dataset.col);
  const piece = event.currentTarget.dataset.piece;

  const isOwnPiece =
    state.match.youAre === 'red'
      ? piece === 'r' || piece === 'R'
      : piece === 'b' || piece === 'B';

  if (isOwnPiece) {
    if (
      state.selection &&
      state.selection.row === row &&
      state.selection.col === col
    ) {
      resetSelection();
    } else {
      highlightMovesForSelection(row, col);
    }
    renderBoard();
    return;
  }

  if (state.highlightTargets.size > 0) {
    tryMove(row, col);
  }
  renderBoard();
};

const renderBoard = () => {
  elements.checkerboard.innerHTML = '';
  if (!state.match) return;

  const board = state.match.board;
  const size = board.length;
  const order = Array.from({ length: size }, (_, i) => i);
  const rowOrder =
    state.match.youAre === 'black' ? [...order].reverse() : order;
  const colOrder =
    state.match.youAre === 'black' ? [...order].reverse() : order;

  rowOrder.forEach((actualRow) => {
    colOrder.forEach((actualCol) => {
      const square = document.createElement('div');
      square.classList.add('square');
      square.classList.add(
        (actualRow + actualCol) % 2 === 0 ? 'light' : 'dark'
      );
      square.dataset.row = actualRow;
      square.dataset.col = actualCol;

      if (
        state.selection &&
        state.selection.row === actualRow &&
        state.selection.col === actualCol
      ) {
        square.classList.add('selected');
      }

      const key = `${actualRow}-${actualCol}`;
      if (state.highlightTargets.has(key)) {
        const { capture } = state.highlightTargets.get(key);
        square.classList.add(capture ? 'capture' : 'highlight');
      }

      const value = board[actualRow][actualCol];
      if (value) {
        const piece = document.createElement('div');
        piece.classList.add('piece');
        piece.dataset.piece = value;
        square.dataset.piece = value;
        if (value === 'r' || value === 'R') {
          piece.classList.add('red');
        } else {
          piece.classList.add('black');
        }
        if (value === 'R' || value === 'B') {
          piece.classList.add('king');
        }
        square.appendChild(piece);
      }

      if ((actualRow + actualCol) % 2 === 1) {
        square.addEventListener('click', handleSquareClick);
      }

      elements.checkerboard.appendChild(square);
    });
  });

  if (state.lastMove) {
    const moveCopy = JSON.parse(JSON.stringify(state.lastMove));
    state.lastMove = null;
    requestAnimationFrame(() => animateMove(moveCopy));
  }
};

const renderScoreboard = () => {
  if (!state.match) return;
  const scores = state.match.scoreboard;
  const countPieces = (color) =>
    state.match.board.flat().filter((piece) => {
      if (!piece) return false;
      if (color === 'red') return piece === 'r' || piece === 'R';
      return piece === 'b' || piece === 'B';
    }).length;
  const redPieces = countPieces('red');
  const blackPieces = countPieces('black');
  elements.scoreboard.innerHTML = `
    <div class="score-card" data-color="red">
      <div class="score-title">Red side</div>
      <div class="score-metric"><span class="score-label">Captures</span><span class="score-value">${scores.red.captures}</span></div>
      <div class="score-metric"><span class="score-label">Pieces</span><span class="score-value">${redPieces}</span></div>
    </div>
    <div class="score-card" data-color="black">
      <div class="score-title">Black side</div>
      <div class="score-metric"><span class="score-label">Captures</span><span class="score-value">${scores.black.captures}</span></div>
      <div class="score-metric"><span class="score-label">Pieces</span><span class="score-value">${blackPieces}</span></div>
    </div>
  `;
};

const renderPlayers = () => {
  if (!state.match) return;
  const { players } = state.match;
  const playerCards = [
    { color: 'red', label: 'Red', info: players.red },
    { color: 'black', label: 'Black', info: players.black }
  ];
  elements.players.innerHTML = playerCards
    .map(({ color, label, info }) => {
      if (!info) {
        return `
          <div class="player-card waiting" data-color="${color}">
            <div class="player-role">${label}</div>
            <div class="player-name">Open seat</div>
            <div class="player-status">Waiting for player</div>
          </div>
        `;
      }
      const isYou = state.user && info.id === state.user.id;
      const status = info.connected ? 'Online' : 'Offline';
      return `
        <div class="player-card${isYou ? ' you' : ''}${
        info.connected ? '' : ' waiting'
      }" data-color="${color}">
          <div class="player-role">${label}</div>
          <div class="player-name">${info.username}${
            isYou ? ' (You)' : ''
          }</div>
          <div class="player-status">${status}</div>
        </div>
      `;
    })
    .join('');
};

const formatMove = (entry, index) => {
  const step = entry.move.path[entry.move.path.length - 1];
  const captures = entry.captured.length;
  const promoted = entry.promoted ? ' (kinged)' : '';
  const captureText = captures ? ` x${captures}` : '';
  const from = `(${entry.move.start.row},${entry.move.start.col})`;
  const to = `(${step.row},${step.col})`;
  return `${index + 1}. ${entry.playerColor.toUpperCase()} ${from} -> ${to}${captureText}${promoted}`;
};

const renderMoves = () => {
  if (!state.match) return;
  elements.movesList.innerHTML = '';
  const total = state.match.moveHistory.length;
  if (elements.moveCount) {
    elements.moveCount.textContent = `${total} move${total === 1 ? '' : 's'}`;
  }
  const firstIndex = Math.max(0, total - 20);
  state.match.moveHistory.slice(firstIndex).forEach((entry, offset) => {
    const li = document.createElement('li');
    li.textContent = formatMove(entry, firstIndex + offset);
    elements.movesList.appendChild(li);
  });
};

const renderMatchMeta = () => {
  if (!state.match) return;
  elements.matchCode.textContent = `Code: ${state.match.code}`;
};

const updateMatchState = (payload) => {
  if (!payload) return;
  const previousMatch = state.match ?? null;
  const existingColor = state.match?.youAre ?? payload.youAre;
  const availableMoves =
    payload.availableMoves ??
    payload.allAvailableMoves?.[existingColor ?? payload.youAre] ??
    [];

  state.match = {
    ...state.match,
    ...payload,
    youAre: existingColor ?? payload.youAre ?? null,
    availableMoves
  };

  handleMatchAudio(previousMatch, state.match);

  resetSelection();
  buildMoveLookup();
  renderMatchMeta();
  renderGameStatus();
  renderTurnIndicator();
  renderBoard();
  renderScoreboard();
  renderPlayers();
  renderMoves();
  renderOutcomeMessage();
  state.pendingMove = false;
};

const renderOutcomeMessage = () => {
  if (!state.match || !state.match.outcome) {
    if (state.match?.status === 'waiting') {
      setGameMessage('Waiting for an opponent to join.', 'info');
    } else {
      setGameMessage();
    }
    return;
  }
  const { outcome } = state.match;
  if (outcome.reason === 'forfeit') {
    if (state.match.youAre) {
      if (outcome.winner === state.match.youAre) {
        setGameMessage('You win by forfeit!', 'success');
      } else {
        setGameMessage('You forfeited the match.', 'error');
      }
    } else if (outcome.winner) {
      setGameMessage(`${outcome.winner.toUpperCase()} wins by forfeit!`, 'info');
    } else {
      setGameMessage('Match ended by forfeit.', 'info');
    }
    return;
  }
  if (outcome.winner === 'red') {
    setGameMessage('Red wins!', 'success');
  } else if (outcome.winner === 'black') {
    setGameMessage('Black wins!', 'success');
  } else {
    setGameMessage('Draw!', 'info');
  }
};

const refreshUserProfile = async () => {
  if (!state.token) return;
  try {
    const data = await API.me();
    saveUser(data.user);
    renderUserChip();
  } catch (error) {
    console.warn('Failed to refresh profile', error);
  }
};

const ensureSocket = () => {
  if (!state.token) return;
  if (state.socket) return;
  state.socket = io({
    auth: { token: state.token }
  });

  state.socket.on('connect', () => {
    if (state.code) {
      state.socket.emit('join-room', { code: state.code });
    }
  });

  state.socket.on('match-state', (match) => {
    updateMatchState(match);
  });

  state.socket.on('move-made', ({ move, match }) => {
    state.lastMove = move;
    updateMatchState(match);
    if (state.match?.turn === state.match?.youAre) {
      setGameMessage();
    }
    state.pendingMove = false;
  });

  state.socket.on('match-ended', ({ match }) => {
    updateMatchState(match);
    refreshUserProfile();
    if (state.leaveTimeout) {
      clearTimeout(state.leaveTimeout);
      state.leaveTimeout = null;
    }
    state.pendingMove = false;
  });

  state.socket.on('error-message', ({ message }) => {
    setGameMessage(message, 'error');
    state.pendingMove = false;
    requestState();
  });

  state.socket.on('move-error', ({ message }) => {
    setGameMessage(message, 'error');
    state.pendingMove = false;
    requestState();
  });

  state.socket.on('match-left', ({ code }) => {
    if (!code) return;
    if (code.toUpperCase() !== state.code) return;
    if (state.leaveTimeout) {
      clearTimeout(state.leaveTimeout);
      state.leaveTimeout = null;
    }
    state.awaitingLeave = false;
    hideLeaveModal();
    window.location.href = '/';
  });

  state.socket.on('disconnect', () => {
    resetSelection();
    state.pendingMove = false;
  });
};

const requestState = () => {
  if (!state.socket || !state.code) return;
  state.socket.emit('request-state', { code: state.code });
};

const copyCodeToClipboard = async () => {
  if (!state.match) return;
  try {
    await navigator.clipboard.writeText(state.match.code);
    setGameMessage('Match code copied to clipboard.', 'success');
    setTimeout(() => setGameMessage(), 2000);
  } catch (error) {
    setGameMessage('Could not copy the match code.', 'error');
  }
};

const enterMatch = async () => {
  if (!state.code) {
    window.location.href = '/';
    return;
  }
  try {
    const { match } = await API.joinMatch(state.code);
    const previousMatch = state.match ?? null;
    state.audio.startPlayedFor = null;
    state.audio.resultPlayedFor = null;
    state.match = match;
    handleMatchAudio(previousMatch, state.match);
    state.awaitingLeave = false;
    if (state.leaveTimeout) {
      clearTimeout(state.leaveTimeout);
      state.leaveTimeout = null;
    }
    state.lastMove = null;
    state.pendingMove = false;
    resetSelection();
    buildMoveLookup();
    renderMatchMeta();
    renderGameStatus();
    renderTurnIndicator();
    renderBoard();
    renderScoreboard();
    renderPlayers();
    renderMoves();
    renderOutcomeMessage();
    ensureSocket();
    if (state.socket?.connected) {
      state.socket.emit('join-room', { code: state.code });
    }
  } catch (error) {
    setGameMessage(error.message, 'error');
  }
};

const ensureSession = async () => {
  if (!state.token) {
    window.location.href = '/';
    return false;
  }
  try {
    const data = await API.me();
    saveUser(data.user);
    renderUserChip();
    return true;
  } catch (error) {
    console.warn('Session validation failed', error);
    session.remove('token');
    session.remove('user');
    window.location.href = '/';
    return false;
  }
};

const init = async () => {
  elements.leaveBtn?.addEventListener('click', showLeaveModal);
  elements.confirmLeaveBtn?.addEventListener('click', performLeave);
  elements.cancelLeaveBtn?.addEventListener('click', hideLeaveModal);
  elements.leaveModal?.addEventListener('click', (event) => {
    if (event.target === elements.leaveModal) {
      hideLeaveModal();
    }
  });
  elements.copyCodeBtn?.addEventListener('click', copyCodeToClipboard);
  document.addEventListener('keydown', handleDocumentKeyDown);
  renderUserChip();

  const ok = await ensureSession();
  if (!ok) return;
  await enterMatch();
};

init();







