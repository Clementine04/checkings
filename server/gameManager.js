const { v4: uuid } = require('uuid');
const dataStore = require('./dataStore');
const {
  createInitialBoard,
  getValidMovesForPlayer,
  validateMove,
  applyMove,
  getOwner,
  hasAnyMoves,
  PLAYERS
} = require('./checkersLogic');

const pieceCount = (board, player) => {
  let count = 0;
  for (let row = 0; row < board.length; row += 1) {
    for (let col = 0; col < board[row].length; col += 1) {
      const piece = board[row][col];
      if (piece && getOwner(piece) === player) {
        count += 1;
      }
    }
  }
  return count;
};

const INITIAL_MOVES_SINCE_CAPTURE_DRAW_LIMIT = 40;

class GameManager {
  constructor() {
    this.matches = new Map();
  }

  generateCode() {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = '';
    for (let i = 0; i < 6; i += 1) {
      code += alphabet[Math.floor(Math.random() * alphabet.length)];
    }
    if (this.matches.has(code)) {
      return this.generateCode();
    }
    return code;
  }

  createMatch(hostUser) {
    const code = this.generateCode();
    const board = createInitialBoard();
    const match = {
      id: uuid(),
      code,
      board,
      players: {
        red: {
          id: hostUser.id,
          username: hostUser.username,
          socketId: null
        },
        black: null
      },
      status: 'waiting',
      turn: PLAYERS.RED,
      scoreboard: {
        red: { captures: 0 },
        black: { captures: 0 }
      },
      moveHistory: [],
      movesSinceCapture: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    this.matches.set(code, match);
    return this.getPublicMatch(match, hostUser.id);
  }

  getMatch(code) {
    return this.matches.get(code);
  }

  getPlayerColor(match, userId) {
    if (match.players.red?.id === userId) return PLAYERS.RED;
    if (match.players.black?.id === userId) return PLAYERS.BLACK;
    return null;
  }

  setPlayerSocket(code, userId, socketId) {
    const match = this.getMatch(code);
    if (!match) return;
    if (match.players.red?.id === userId) {
      match.players.red.socketId = socketId;
    } else if (match.players.black?.id === userId) {
      match.players.black.socketId = socketId;
    }
  }

  removeSocket(socketId) {
    for (const match of this.matches.values()) {
      if (match.players.red?.socketId === socketId) {
        match.players.red.socketId = null;
      }
      if (match.players.black?.socketId === socketId) {
        match.players.black.socketId = null;
      }
    }
  }

  joinMatch(code, user) {
    const match = this.getMatch(code);
    if (!match) {
      const error = new Error('Match not found.');
      error.code = 'NOT_FOUND';
      throw error;
    }
    const existingColor = this.getPlayerColor(match, user.id);
    if (existingColor) {
      return this.getPublicMatch(match, user.id);
    }
    if (match.players.red && match.players.black) {
      const error = new Error('Match is full.');
      error.code = 'FULL';
      throw error;
    }
    if (!match.players.black) {
      match.players.black = {
        id: user.id,
        username: user.username,
        socketId: null
      };
      match.status = 'active';
      match.updatedAt = new Date().toISOString();
    } else if (!match.players.red) {
      match.players.red = {
        id: user.id,
        username: user.username,
        socketId: null
      };
      match.status = 'active';
      match.updatedAt = new Date().toISOString();
    } else {
      const error = new Error('Match is full.');
      error.code = 'FULL';
      throw error;
    }
    return this.getPublicMatch(match, user.id);
  }

  async leaveMatch(code, userId) {
    const match = this.getMatch(code);
    if (!match) return { match: null, forfeit: false };
    const color = this.getPlayerColor(match, userId);
    if (!color) return { match, forfeit: false };

    if (match.status === 'active' && !match.outcome) {
      if (match.players[color]) {
        match.players[color].socketId = null;
      }
      const opponentColor =
        color === PLAYERS.RED ? PLAYERS.BLACK : PLAYERS.RED;
      const outcome = {
        status: 'finished',
        winner: opponentColor,
        reason: 'forfeit'
      };
      await this.completeMatch(match, outcome);
      return { match, forfeit: true, outcome };
    }

    match.players[color] = null;
    match.status = 'waiting';
    match.updatedAt = new Date().toISOString();
    return { match, forfeit: false };
  }

  async handleMove(code, userId, proposedMove) {
    const match = this.getMatch(code);
    if (!match) {
      const error = new Error('Match not found.');
      error.code = 'NOT_FOUND';
      throw error;
    }
    if (match.status !== 'active') {
      const error = new Error('Match is not active.');
      error.code = 'NOT_ACTIVE';
      throw error;
    }
    const playerColor = this.getPlayerColor(match, userId);
    if (!playerColor) {
      const error = new Error('Player not part of this match.');
      error.code = 'UNAUTHORIZED';
      throw error;
    }
    if (match.turn !== playerColor) {
      const error = new Error('Not your turn.');
      error.code = 'NOT_TURN';
      throw error;
    }

    if (
      !proposedMove ||
      !proposedMove.start ||
      !Array.isArray(proposedMove.path) ||
      proposedMove.path.length === 0
    ) {
      const error = new Error('Invalid move payload.');
      error.code = 'INVALID';
      throw error;
    }

    const sanitizedMove = {
      start: {
        row: proposedMove.start.row,
        col: proposedMove.start.col
      },
      path: proposedMove.path.map((step) => ({
        row: step.row,
        col: step.col
      }))
    };

    const validMove = validateMove(match.board, playerColor, sanitizedMove);
    if (!validMove) {
      const error = new Error('Illegal move.');
      error.code = 'ILLEGAL';
      throw error;
    }

    const result = applyMove(match.board, sanitizedMove);
    match.board = result.board;
    const captureDelta = result.captured.length;
    if (captureDelta > 0) {
      match.movesSinceCapture = 0;
    } else {
      match.movesSinceCapture += 1;
    }
    match.scoreboard[playerColor].captures += captureDelta;
    match.turn = playerColor === PLAYERS.RED ? PLAYERS.BLACK : PLAYERS.RED;
    match.updatedAt = new Date().toISOString();
    match.moveHistory.push({
      playerColor,
      move: sanitizedMove,
      captured: result.captured,
      promoted: result.promoted,
      timestamp: match.updatedAt
    });

    const outcome = this.evaluateOutcome(match, playerColor);
    if (outcome.status === 'finished') {
      await this.completeMatch(match, outcome);
    }

    return {
      match: this.getPublicMatch(match, userId),
      move: {
        playerColor,
        start: sanitizedMove.start,
        path: sanitizedMove.path,
        captured: result.captured,
        promoted: result.promoted
      },
      outcome
    };
  }

  evaluateOutcome(match, latestPlayerColor) {
    const redPieces = pieceCount(match.board, PLAYERS.RED);
    const blackPieces = pieceCount(match.board, PLAYERS.BLACK);
    if (redPieces === 0) {
      return { status: 'finished', winner: PLAYERS.BLACK, reason: 'all_captured' };
    }
    if (blackPieces === 0) {
      return { status: 'finished', winner: PLAYERS.RED, reason: 'all_captured' };
    }

    const opponent =
      latestPlayerColor === PLAYERS.RED ? PLAYERS.BLACK : PLAYERS.RED;
    if (!hasAnyMoves(match.board, opponent)) {
      return { status: 'finished', winner: latestPlayerColor, reason: 'no_moves' };
    }

    if (match.movesSinceCapture >= INITIAL_MOVES_SINCE_CAPTURE_DRAW_LIMIT) {
      return { status: 'finished', winner: null, reason: 'stale' };
    }

    return { status: 'in_progress' };
  }

  async completeMatch(match, outcome) {
    if (match.outcome?.status === 'finished') {
      return match.outcome;
    }
    match.status = 'finished';
    match.finishedAt = new Date().toISOString();
    match.outcome = outcome;
    const redUser =
      match.players.red && (await dataStore.getUserById(match.players.red.id));
    const blackUser =
      match.players.black &&
      (await dataStore.getUserById(match.players.black.id));

    if (outcome.winner === PLAYERS.RED && redUser && blackUser) {
      redUser.stats.wins += 1;
      blackUser.stats.losses += 1;
      await dataStore.updateUser(redUser);
      await dataStore.updateUser(blackUser);
    } else if (outcome.winner === PLAYERS.BLACK && redUser && blackUser) {
      blackUser.stats.wins += 1;
      redUser.stats.losses += 1;
      await dataStore.updateUser(blackUser);
      await dataStore.updateUser(redUser);
    } else if (outcome.winner === null && redUser && blackUser) {
      redUser.stats.draws += 1;
      blackUser.stats.draws += 1;
      await dataStore.updateUser(redUser);
      await dataStore.updateUser(blackUser);
    }

    await dataStore.recordMatch({
      id: match.id,
      code: match.code,
      startedAt: match.createdAt,
      finishedAt: match.finishedAt,
      players: {
        red: match.players.red
          ? { id: match.players.red.id, username: match.players.red.username }
          : null,
        black: match.players.black
          ? { id: match.players.black.id, username: match.players.black.username }
          : null
      },
      outcome,
      moves: match.moveHistory
    });
  }

  getPublicMatch(match, userId) {
    const color = userId ? this.getPlayerColor(match, userId) : null;
    const redMoves =
      match.status === 'active'
        ? getValidMovesForPlayer(match.board, PLAYERS.RED)
        : [];
    const blackMoves =
      match.status === 'active'
        ? getValidMovesForPlayer(match.board, PLAYERS.BLACK)
        : [];
    const availableMoves =
      color === PLAYERS.RED
        ? redMoves
        : color === PLAYERS.BLACK
        ? blackMoves
        : [];
    return {
      code: match.code,
      status: match.status,
      turn: match.turn,
      board: match.board,
      youAre: color,
      players: {
        red: match.players.red
          ? {
              id: match.players.red.id,
              username: match.players.red.username,
              connected: Boolean(match.players.red.socketId)
            }
          : null,
        black: match.players.black
          ? {
              id: match.players.black.id,
              username: match.players.black.username,
              connected: Boolean(match.players.black.socketId)
            }
          : null
      },
      scoreboard: match.scoreboard,
      moveHistory: match.moveHistory,
      outcome: match.outcome ?? null,
      createdAt: match.createdAt,
      updatedAt: match.updatedAt,
      availableMoves,
      allAvailableMoves: {
        red: redMoves,
        black: blackMoves
      }
    };
  }
}

module.exports = new GameManager();
