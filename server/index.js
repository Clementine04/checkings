const path = require('path');
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const dataStore = require('./dataStore');
const { router: authRouter } = require('./authRouter');
const { authenticate, publicUser } = require('./middleware');
const sessionStore = require('./sessionStore');
const gameManager = require('./gameManager');

const PORT = process.env.PORT || 3000;

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.json());
app.use(express.static(path.join(process.cwd(), 'public')));

app.use('/api/auth', authRouter);

app.get('/api/leaderboard', authenticate, async (req, res) => {
  const leaderboard = await dataStore.getLeaderboard();
  res.json({ leaderboard });
});

app.post('/api/matches', authenticate, (req, res) => {
  const match = gameManager.createMatch(req.user);
  res.json({ match });
});

app.post('/api/matches/join', authenticate, (req, res) => {
  const { code } = req.body ?? {};
  if (!code) {
    return res.status(400).json({ message: 'Match code is required.' });
  }
  try {
    const match = gameManager.joinMatch(code.trim().toUpperCase(), req.user);
    return res.json({ match });
  } catch (error) {
    if (error.code === 'NOT_FOUND') {
      return res.status(404).json({ message: 'Match not found.' });
    }
    if (error.code === 'FULL') {
      return res.status(409).json({ message: 'Match already has two players.' });
    }
    console.error('Join match error:', error);
    return res.status(500).json({ message: 'Internal server error.' });
  }
});

app.get('/api/matches/:code', authenticate, (req, res) => {
  const code = req.params.code.toUpperCase();
  const match = gameManager.getMatch(code);
  if (!match) {
    return res.status(404).json({ message: 'Match not found.' });
  }
  return res.json({ match: gameManager.getPublicMatch(match, req.user.id) });
});

app.get('/api/history', authenticate, async (req, res) => {
  const matches = await dataStore.getAllMatches();
  res.json({ matches });
});

io.use((socket, next) => {
  const token = socket.handshake.auth?.token;
  const session = sessionStore.getSession(token);
  if (!session) {
    return next(new Error('Unauthorized'));
  }
  dataStore
    .getUserById(session.userId)
    .then((user) => {
      if (!user) {
        return next(new Error('Unauthorized'));
      }
      socket.user = user;
      return next();
    })
    .catch((error) => next(error));
});

io.on('connection', (socket) => {
  const user = socket.user;

  socket.on('join-room', (payload) => {
    const { code } = payload ?? {};
    if (!code) {
      socket.emit('error-message', { message: 'Match code required.' });
      return;
    }
    const upperCode = code.toUpperCase();
    const match = gameManager.getMatch(upperCode);
    if (!match) {
      socket.emit('error-message', { message: 'Match not found.' });
      return;
    }
    const color = gameManager.getPlayerColor(match, user.id);
    if (!color) {
      try {
        gameManager.joinMatch(upperCode, user);
      } catch (error) {
        socket.emit('error-message', { message: error.message });
        return;
      }
    }
    socket.join(upperCode);
    gameManager.setPlayerSocket(upperCode, user.id, socket.id);
    const publicMatch = gameManager.getPublicMatch(match, user.id);
    socket.emit('match-state', publicMatch);
    socket.to(upperCode).emit('player-joined', {
      user: publicUser(user),
      color: gameManager.getPlayerColor(match, user.id)
    });
    const redPlayer = match.players.red;
    const blackPlayer = match.players.black;
    if (redPlayer?.socketId) {
      io.to(redPlayer.socketId).emit(
        'match-state',
        gameManager.getPublicMatch(match, redPlayer.id)
      );
    }
    if (blackPlayer?.socketId) {
      io.to(blackPlayer.socketId).emit(
        'match-state',
        gameManager.getPublicMatch(match, blackPlayer.id)
      );
    }
    socket.to(upperCode).emit('match-state', gameManager.getPublicMatch(match));
  });

  socket.on('leave-room', async ({ code }) => {
    if (!code) return;
    const upperCode = code.toUpperCase();
    const result = await gameManager.leaveMatch(upperCode, user.id);
    socket.leave(upperCode);
    socket.emit('match-left', { code: upperCode });
    if (!result.match) return;

    const updatedMatch = gameManager.getMatch(upperCode);
    if (result.forfeit && result.outcome) {
      const publicForLeaver = gameManager.getPublicMatch(updatedMatch, user.id);
      socket.emit('match-ended', {
        outcome: result.outcome,
        match: publicForLeaver
      });

      const redPlayer = updatedMatch.players.red;
      const blackPlayer = updatedMatch.players.black;

      const notifyPlayer = (player) => {
        if (!player?.socketId || player.id === user.id) return;
        io.to(player.socketId).emit('match-ended', {
          outcome: result.outcome,
          match: gameManager.getPublicMatch(updatedMatch, player.id)
        });
      };

      notifyPlayer(redPlayer);
      notifyPlayer(blackPlayer);

      socket.to(upperCode).emit('match-ended', {
        outcome: result.outcome,
        match: gameManager.getPublicMatch(updatedMatch)
      });
    } else {
      io.to(upperCode).emit(
        'match-state',
        gameManager.getPublicMatch(result.match)
      );
    }
  });

  socket.on('make-move', async ({ code, move }) => {
    if (!code || !move) {
      socket.emit('move-error', { message: 'Invalid move payload.' });
      return;
    }
    try {
      const result = await gameManager.handleMove(
        code.toUpperCase(),
        user.id,
        move
      );
      const updatedMatch = gameManager.getMatch(code.toUpperCase());
      const moverView = gameManager.getPublicMatch(updatedMatch, user.id);
      socket.emit('move-made', {
        move: result.move,
        match: moverView
      });

      const redPlayer = updatedMatch.players.red;
      const blackPlayer = updatedMatch.players.black;
      const moverColor = moverView.youAre;
      const opponentPlayer =
        moverColor === 'red' ? blackPlayer : moverColor === 'black' ? redPlayer : null;

      if (opponentPlayer?.socketId) {
        io.to(opponentPlayer.socketId).emit('move-made', {
          move: result.move,
          match: gameManager.getPublicMatch(updatedMatch, opponentPlayer.id)
        });
      }

      socket.to(code.toUpperCase()).emit('move-made', {
        move: result.move,
        match: gameManager.getPublicMatch(updatedMatch)
      });

      if (result.outcome.status === 'finished') {
        const basePayload = {
          outcome: result.outcome,
          match: gameManager.getPublicMatch(updatedMatch)
        };
        socket.emit('match-ended', {
          outcome: result.outcome,
          match: moverView
        });
        if (opponentPlayer?.socketId) {
          io.to(opponentPlayer.socketId).emit('match-ended', {
            outcome: result.outcome,
            match: gameManager.getPublicMatch(
              updatedMatch,
              opponentPlayer.id
            )
          });
        }
        socket.to(code.toUpperCase()).emit('match-ended', basePayload);
      }
    } catch (error) {
      socket.emit('move-error', { message: error.message });
    }
  });

  socket.on('request-state', ({ code }) => {
    if (!code) return;
    const match = gameManager.getMatch(code.toUpperCase());
    if (!match) {
      socket.emit('error-message', { message: 'Match not found.' });
      return;
    }
    socket.emit('match-state', gameManager.getPublicMatch(match, user.id));
  });

  socket.on('disconnect', () => {
    gameManager.removeSocket(socket.id);
  });
});

const start = async () => {
  await dataStore.ready;
  server.listen(PORT, () => {
    console.log(`Checkers server listening on http://localhost:${PORT}`);
  });
};

start();
