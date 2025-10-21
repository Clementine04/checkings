const BOARD_SIZE = 8;

const PIECES = {
  RED_MAN: 'r',
  RED_KING: 'R',
  BLACK_MAN: 'b',
  BLACK_KING: 'B'
};

const PLAYERS = {
  RED: 'red',
  BLACK: 'black'
};

const cloneBoard = (board) =>
  board.map((row) => row.map((cell) => (cell === null ? null : cell)));

const getOwner = (piece) => {
  if (piece === PIECES.RED_MAN || piece === PIECES.RED_KING) return PLAYERS.RED;
  if (piece === PIECES.BLACK_MAN || piece === PIECES.BLACK_KING)
    return PLAYERS.BLACK;
  return null;
};

const isKing = (piece) =>
  piece === PIECES.RED_KING || piece === PIECES.BLACK_KING;

const makeKing = (piece) => {
  if (piece === PIECES.RED_MAN) return PIECES.RED_KING;
  if (piece === PIECES.BLACK_MAN) return PIECES.BLACK_KING;
  return piece;
};

const shouldPromote = (piece, row) => {
  if (piece === PIECES.RED_MAN && row === 0) return true;
  if (piece === PIECES.BLACK_MAN && row === BOARD_SIZE - 1) return true;
  return false;
};

const inBounds = (row, col) =>
  row >= 0 && row < BOARD_SIZE && col >= 0 && col < BOARD_SIZE;

const movementDirections = (piece) => {
  if (isKing(piece)) {
    return [
      [-1, -1],
      [-1, 1],
      [1, -1],
      [1, 1]
    ];
  }
  if (piece === PIECES.RED_MAN) {
    return [
      [-1, -1],
      [-1, 1]
    ];
  }
  return [
    [1, -1],
    [1, 1]
  ];
};

const createInitialBoard = () => {
  const board = Array.from({ length: BOARD_SIZE }, () =>
    Array.from({ length: BOARD_SIZE }, () => null)
  );
  for (let row = 0; row < BOARD_SIZE; row += 1) {
    for (let col = 0; col < BOARD_SIZE; col += 1) {
      if ((row + col) % 2 === 0) continue;
      if (row <= 2) {
        board[row][col] = PIECES.BLACK_MAN;
      } else if (row >= BOARD_SIZE - 3) {
        board[row][col] = PIECES.RED_MAN;
      }
    }
  }
  return board;
};

const getSimpleMovesForPiece = (board, row, col, piece) => {
  const moves = [];
  for (const [dRow, dCol] of movementDirections(piece)) {
    const newRow = row + dRow;
    const newCol = col + dCol;
    if (inBounds(newRow, newCol) && board[newRow][newCol] === null) {
      moves.push({
        start: { row, col },
        path: [{ row: newRow, col: newCol }],
        captures: [],
        isCapture: false
      });
    }
  }
  return moves;
};

const getCaptureMovesForPiece = (board, row, col, piece) => {
  const sequences = [];

  const search = (currentRow, currentCol, currentBoard, path, captured) => {
    let foundCapture = false;
    const dirs = movementDirections(piece);
    for (const [dRow, dCol] of dirs) {
      const midRow = currentRow + dRow;
      const midCol = currentCol + dCol;
      const landingRow = currentRow + dRow * 2;
      const landingCol = currentCol + dCol * 2;
      if (!inBounds(landingRow, landingCol) || !inBounds(midRow, midCol)) {
        continue;
      }
      const target = currentBoard[midRow][midCol];
      if (
        target &&
        getOwner(target) !== getOwner(piece) &&
        currentBoard[landingRow][landingCol] === null
      ) {
        foundCapture = true;
        const boardCopy = cloneBoard(currentBoard);
        boardCopy[currentRow][currentCol] = null;
        boardCopy[midRow][midCol] = null;
        const promoted =
          shouldPromote(piece, landingRow) && !isKing(piece)
            ? makeKing(piece)
            : piece;
        boardCopy[landingRow][landingCol] = promoted;

        const nextPath = [...path, { row: landingRow, col: landingCol }];
        const nextCaptured = [...captured, { row: midRow, col: midCol }];

        if (promoted !== piece) {
          sequences.push({
            start: { row, col },
            path: nextPath,
            captures: nextCaptured,
            isCapture: true
          });
        } else {
          search(landingRow, landingCol, boardCopy, nextPath, nextCaptured);
        }
      }
    }
    if (!foundCapture && path.length > 0) {
      sequences.push({
        start: { row, col },
        path,
        captures: captured,
        isCapture: true
      });
    }
  };

  search(row, col, board, [], []);
  return sequences;
};

const getValidMovesForPlayer = (board, player) => {
  const captureMoves = [];
  const simpleMoves = [];

  for (let row = 0; row < BOARD_SIZE; row += 1) {
    for (let col = 0; col < BOARD_SIZE; col += 1) {
      const piece = board[row][col];
      if (!piece) continue;
      if (getOwner(piece) !== player) continue;
      const pieceCaptureMoves = getCaptureMovesForPiece(board, row, col, piece);
      if (pieceCaptureMoves.length > 0) {
        captureMoves.push(...pieceCaptureMoves);
      } else {
        simpleMoves.push(
          ...getSimpleMovesForPiece(board, row, col, piece).map((move) => ({
            ...move,
            piece
          }))
        );
      }
    }
  }

  if (captureMoves.length > 0) {
    return captureMoves.map((move) => ({ ...move, piece: board[move.start.row][move.start.col] }));
  }
  return simpleMoves;
};

const movesEqual = (a, b) => {
  if (a.start.row !== b.start.row || a.start.col !== b.start.col) return false;
  if (a.path.length !== b.path.length) return false;
  for (let i = 0; i < a.path.length; i += 1) {
    if (a.path[i].row !== b.path[i].row || a.path[i].col !== b.path[i].col) {
      return false;
    }
  }
  return true;
};

const validateMove = (board, player, move) => {
  const validMoves = getValidMovesForPlayer(board, player);
  return validMoves.find((valid) => movesEqual(valid, move));
};

const applyMove = (board, move) => {
  const nextBoard = cloneBoard(board);
  const startPiece = nextBoard[move.start.row][move.start.col];
  nextBoard[move.start.row][move.start.col] = null;
  const capturedSquares = [];

  let currentPiece = startPiece;
  let previous = move.start;
  for (const step of move.path) {
    if (Math.abs(step.row - previous.row) === 2) {
      const capturedRow = (step.row + previous.row) / 2;
      const capturedCol = (step.col + previous.col) / 2;
      capturedSquares.push({ row: capturedRow, col: capturedCol });
      nextBoard[capturedRow][capturedCol] = null;
    }
    previous = step;
  }
  const finalDestination = move.path[move.path.length - 1];
  let finalPiece = currentPiece;
  if (!isKing(currentPiece) && shouldPromote(currentPiece, finalDestination.row)) {
    finalPiece = makeKing(currentPiece);
  }
  nextBoard[finalDestination.row][finalDestination.col] = finalPiece;

  return {
    board: nextBoard,
    captured: capturedSquares,
    promoted: finalPiece !== currentPiece
  };
};

const hasAnyMoves = (board, player) => getValidMovesForPlayer(board, player).length > 0;

module.exports = {
  BOARD_SIZE,
  PIECES,
  PLAYERS,
  createInitialBoard,
  getValidMovesForPlayer,
  validateMove,
  applyMove,
  getOwner,
  hasAnyMoves
};
