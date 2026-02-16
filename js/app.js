/* ============================================================
   WORDLY — Main Game Engine
   ============================================================ */

(() => {
  'use strict';

  // ---- DOM References ----
  const $ = id => document.getElementById(id);
  const boardEl = $('board');
  const boardWrapper = boardEl.parentElement;
  const keyboardEl = $('keyboard');
  const toastContainer = $('toast-container');
  const modeBadgeText = $('mode-badge-text');
  const modeBadgeInfo = $('mode-badge-info');
  const modeBadge = $('mode-badge');
  const timerBar = $('timer-bar');
  const timerFill = $('timer-fill');
  const timerText = $('timer-text');
  const streakCounter = $('streak-counter');
  const streakNum = $('streak-num');

  // ---- Init Animations ----
  const particles = new ParticleSystem($('particles-canvas'));
  const confetti = new ConfettiSystem($('confetti-canvas'));

  // ---- Game State ----
  const DEFAULT_SETTINGS = {
    wordLength: 5,
    maxGuesses: 6,
    realWords: true,
    keepTrying: false,
    strictGuesses: false,
    showHint: false,
    theme: 'dark',
    colorblind: false,
    animSpeed: 'normal',
    timerSeconds: 60,
  };

  let settings = { ...DEFAULT_SETTINGS };
  let currentMode = 'classic';
  let targetWord = '';
  let targetWord2 = ''; // For duet mode
  let guesses = [];
  let currentGuess = '';
  let currentRow = 0;
  let gameOver = false;
  let gameWon = false;
  let streak = 0;
  let timerInterval = null;
  let timeLeft = 0;
  let isKeepTryingActive = false;
  let absurdPossibleWords = []; // For absurd mode

  // Stats
  let stats = loadStats();

  // ---- Mode Definitions ----
  const MODES = {
    classic: {
      name: 'Classic', emoji: '🎯',
      desc: (s) => `${s.wordLength} letters · ${s.maxGuesses} guesses`,
      setup: (s) => ({ ...s }),
    },
    zen: {
      name: 'Zen', emoji: '🧘',
      desc: () => 'Unlimited guesses · No pressure',
      setup: (s) => ({ ...s, maxGuesses: 99, keepTrying: true }),
    },
    speed: {
      name: 'Speed Run', emoji: '⚡',
      desc: (s) => `${s.timerSeconds}s timer · ${s.wordLength} letters`,
      setup: (s) => ({ ...s }),
      hasTimer: true,
    },
    hard: {
      name: 'Hard Mode', emoji: '💀',
      desc: (s) => `Must use hints · ${s.wordLength} letters`,
      setup: (s) => ({ ...s }),
      enforceHints: true,
    },
    marathon: {
      name: 'Marathon', emoji: '🏃',
      desc: () => 'Endless streak challenge',
      setup: (s) => ({ ...s }),
      isMarathon: true,
    },
    absurd: {
      name: 'Absurd', emoji: '🤯',
      desc: (s) => `The word dodges you! · ${s.wordLength} letters`,
      setup: (s) => ({ ...s }),
      isAbsurd: true,
    },
    blind: {
      name: 'Blind', emoji: '🙈',
      desc: (s) => `Letters vanish · ${s.wordLength} letters`,
      setup: (s) => ({ ...s }),
      isBlind: true,
    },
    mirror: {
      name: 'Mirror', emoji: '🪞',
      desc: (s) => `Reversed! · ${s.wordLength} letters`,
      setup: (s) => ({ ...s }),
      isMirror: true,
    },
    duet: {
      name: 'Duet', emoji: '🎭',
      desc: (s) => `Two words! · ${s.wordLength} letters each`,
      setup: (s) => ({ ...s, maxGuesses: s.maxGuesses + 3 }),
      isDuet: true,
    },
    chaos: {
      name: 'Chaos', emoji: '🌀',
      desc: (s) => `Random colors! · ${s.wordLength} letters`,
      setup: (s) => ({ ...s }),
      isChaos: true,
    },
    custom: {
      name: 'Custom', emoji: '⚙️',
      desc: (s) => `${s.wordLength} letters · ${s.maxGuesses >= 99 ? '∞' : s.maxGuesses} guesses`,
      setup: (s) => ({ ...s }),
    },
  };

  // ---- Initialize ----
  function init() {
    loadSettings();
    applyTheme();
    setupEventListeners();
    showHelpOnFirstVisit();
    newGame();
  }

  // ---- New Game ----
  function newGame() {
    const modeConfig = MODES[currentMode];
    const modeSettings = modeConfig.setup(settings);

    // Reset state
    guesses = [];
    currentGuess = '';
    currentRow = 0;
    gameOver = false;
    gameWon = false;
    isKeepTryingActive = false;

    // Pick target word
    if (settings.realWords) {
      targetWord = getRandomWord(modeSettings.wordLength) || generateRandomLetters(modeSettings.wordLength);
    } else {
      targetWord = generateRandomLetters(modeSettings.wordLength);
    }

    // Mirror mode: reverse the word
    if (modeConfig.isMirror) {
      targetWord = targetWord.split('').reverse().join('');
    }

    // Duet mode: pick second word
    if (modeConfig.isDuet) {
      targetWord2 = settings.realWords
        ? getRandomWord(modeSettings.wordLength) || generateRandomLetters(modeSettings.wordLength)
        : generateRandomLetters(modeSettings.wordLength);
    }

    // Absurd mode: prepare possible words
    if (modeConfig.isAbsurd) {
      const wordList = WORDS[modeSettings.wordLength];
      absurdPossibleWords = wordList ? [...wordList.map(w => w.toUpperCase())] : [targetWord];
    }

    // Build board
    buildBoard(modeSettings);
    resetKeyboard();
    updateModeBadge(modeConfig, modeSettings);

    // Timer
    clearInterval(timerInterval);
    if (modeConfig.hasTimer) {
      timeLeft = modeSettings.timerSeconds;
      timerBar.style.display = 'block';
      updateTimerUI();
      timerInterval = setInterval(() => {
        timeLeft--;
        updateTimerUI();
        if (timeLeft <= 0) {
          clearInterval(timerInterval);
          handleLose();
        }
      }, 1000);
    } else {
      timerBar.style.display = 'none';
    }

    // Streak counter
    if (modeConfig.isMarathon) {
      streakCounter.style.display = 'flex';
      streakNum.textContent = streak;
    } else {
      streakCounter.style.display = 'none';
      streak = 0;
    }

    // Mirror mode body attr
    if (modeConfig.isMirror) {
      document.body.setAttribute('data-mode', 'mirror');
    } else {
      document.body.removeAttribute('data-mode');
    }

    // Close any open modals
    closeAllModals();
  }

  // ---- Build Board ----
  function buildBoard(modeSettings) {
    const maxRows = Math.min(modeSettings.maxGuesses, 15); // Cap visual rows
    const cols = modeSettings.wordLength;

    boardEl.innerHTML = '';
    boardEl.style.gridTemplateColumns = `repeat(${cols}, var(--tile-size))`;
    boardEl.style.gridTemplateRows = `repeat(${maxRows}, var(--tile-size))`;

    for (let r = 0; r < maxRows; r++) {
      for (let c = 0; c < cols; c++) {
        const tile = document.createElement('div');
        tile.className = 'tile';
        tile.dataset.row = r;
        tile.dataset.col = c;
        boardEl.appendChild(tile);
      }
    }

    // Duet: build second board
    if (MODES[currentMode].isDuet) {
      boardWrapper.classList.add('duet');
      let board2 = document.getElementById('board2');
      if (!board2) {
        board2 = document.createElement('div');
        board2.className = 'board';
        board2.id = 'board2';
        boardWrapper.appendChild(board2);
      }
      board2.innerHTML = '';
      board2.style.gridTemplateColumns = `repeat(${cols}, var(--tile-size))`;
      board2.style.gridTemplateRows = `repeat(${maxRows}, var(--tile-size))`;
      for (let r = 0; r < maxRows; r++) {
        for (let c = 0; c < cols; c++) {
          const tile = document.createElement('div');
          tile.className = 'tile';
          tile.dataset.row = r;
          tile.dataset.col = c;
          board2.appendChild(tile);
        }
      }
    } else {
      boardWrapper.classList.remove('duet');
      const board2 = document.getElementById('board2');
      if (board2) board2.remove();
    }

    // Adjust tile size for longer words
    const root = document.documentElement;
    if (cols >= 15) {
      root.style.setProperty('--tile-size', '30px');
      root.style.setProperty('--tile-font', '0.9rem');
    } else if (cols >= 12) {
      root.style.setProperty('--tile-size', '36px');
      root.style.setProperty('--tile-font', '1.1rem');
    } else if (cols >= 10) {
      root.style.setProperty('--tile-size', '42px');
      root.style.setProperty('--tile-font', '1.3rem');
    } else if (cols >= 8) {
      root.style.setProperty('--tile-size', '50px');
      root.style.setProperty('--tile-font', '1.5rem');
    } else if (cols >= 7) {
      root.style.setProperty('--tile-size', '54px');
      root.style.setProperty('--tile-font', '1.7rem');
    } else if (cols >= 6) {
      root.style.setProperty('--tile-size', '58px');
      root.style.setProperty('--tile-font', '1.8rem');
    } else {
      root.style.setProperty('--tile-size', '62px');
      root.style.setProperty('--tile-font', '2rem');
    }
  }

  // ---- Get Tiles for a Row ----
  function getTilesForRow(row, boardId = 'board') {
    const board = document.getElementById(boardId);
    if (!board) return [];
    return Array.from(board.querySelectorAll(`.tile[data-row="${row}"]`));
  }

  // ---- Input Handling ----
  function handleKeyPress(key) {
    if (gameOver && !isKeepTryingActive) return;

    if (key === 'Enter') {
      submitGuess();
    } else if (key === 'Backspace') {
      deleteLetter();
    } else if (/^[A-Z]$/i.test(key)) {
      addLetter(key.toUpperCase());
    }
  }

  function addLetter(letter) {
    const modeSettings = MODES[currentMode].setup(settings);
    if (currentGuess.length >= modeSettings.wordLength) return;

    currentGuess += letter;
    const col = currentGuess.length - 1;
    const tiles = getTilesForRow(currentRow);
    if (tiles[col]) {
      tiles[col].textContent = letter;
      tiles[col].classList.add('filled', 'active');
      setTimeout(() => tiles[col].classList.remove('active'), 150);
    }

    // Also update duet board
    if (MODES[currentMode].isDuet) {
      const tiles2 = getTilesForRow(currentRow, 'board2');
      if (tiles2[col]) {
        tiles2[col].textContent = letter;
        tiles2[col].classList.add('filled', 'active');
        setTimeout(() => tiles2[col].classList.remove('active'), 150);
      }
    }
  }

  function deleteLetter() {
    if (currentGuess.length === 0) return;
    const col = currentGuess.length - 1;
    currentGuess = currentGuess.slice(0, -1);
    const tiles = getTilesForRow(currentRow);
    if (tiles[col]) {
      tiles[col].textContent = '';
      tiles[col].classList.remove('filled');
    }
    if (MODES[currentMode].isDuet) {
      const tiles2 = getTilesForRow(currentRow, 'board2');
      if (tiles2[col]) {
        tiles2[col].textContent = '';
        tiles2[col].classList.remove('filled');
      }
    }
  }

  // ---- Submit Guess ----
  function submitGuess() {
    const modeConfig = MODES[currentMode];
    const modeSettings = modeConfig.setup(settings);

    if (currentGuess.length !== modeSettings.wordLength) {
      shakeRow(currentRow);
      showToast('Not enough letters');
      return;
    }

    // Check if valid word (only if strict guesses ON and real words mode)
    if (modeSettings.strictGuesses && modeSettings.realWords && !isValidWord(currentGuess)) {
      showToast('Not in word list — but go ahead!', 1200);
    }

    // Hard mode: enforce discovered hints
    if (modeConfig.enforceHints && guesses.length > 0) {
      const violation = checkHardModeViolation(currentGuess);
      if (violation) {
        shakeRow(currentRow);
        showToast(violation);
        return;
      }
    }

    // Absurd mode: dodge the guess
    if (modeConfig.isAbsurd && absurdPossibleWords.length > 1) {
      absurdDodge(currentGuess);
    }

    const guess = currentGuess;
    guesses.push(guess);
    currentGuess = '';

    // Evaluate and animate
    const result1 = evaluateGuess(guess, targetWord);
    animateReveal(currentRow, guess, result1, 'board');

    if (modeConfig.isDuet) {
      const result2 = evaluateGuess(guess, targetWord2);
      animateReveal(currentRow, guess, result2, 'board2');
    }

    // Check win/lose after animation
    const flipTime = getFlipDuration() * modeSettings.wordLength + 300;
    setTimeout(() => {
      const won1 = guess === targetWord;
      const won2 = modeConfig.isDuet ? guess === targetWord2 : true;
      const isWin = won1 && won2;

      // For duet, you can also win if you've guessed both words across different guesses
      let duetFullWin = false;
      if (modeConfig.isDuet) {
        const guessedWord1 = guesses.some(g => g === targetWord);
        const guessedWord2 = guesses.some(g => g === targetWord2);
        duetFullWin = guessedWord1 && guessedWord2;
      }

      if (isWin || duetFullWin) {
        handleWin();
      } else if (currentRow + 1 >= Math.min(modeSettings.maxGuesses, 15) && !modeSettings.keepTrying) {
        handleLose();
      } else {
        currentRow++;
        // Add more rows if we're in zen/keep-trying mode and running out of visible rows
        if (currentRow >= Math.min(modeSettings.maxGuesses, 15) && modeSettings.keepTrying) {
          addExtraRow(modeSettings.wordLength);
        }
      }
    }, flipTime);
  }

  // ---- Evaluate Guess ----
  function evaluateGuess(guess, target) {
    const result = new Array(guess.length).fill('absent');
    const targetArr = target.split('');
    const guessArr = guess.split('');
    const used = new Array(target.length).fill(false);

    // First pass: correct positions
    for (let i = 0; i < guessArr.length; i++) {
      if (guessArr[i] === targetArr[i]) {
        result[i] = 'correct';
        used[i] = true;
      }
    }

    // Second pass: present but wrong position
    for (let i = 0; i < guessArr.length; i++) {
      if (result[i] === 'correct') continue;
      for (let j = 0; j < targetArr.length; j++) {
        if (!used[j] && guessArr[i] === targetArr[j]) {
          result[i] = 'present';
          used[j] = true;
          break;
        }
      }
    }

    return result;
  }

  // ---- Chaos Mode: Randomize some results ----
  function chaosifyResult(result) {
    return result.map(r => {
      if (Math.random() < 0.15) {
        // 15% chance to swap a result
        const options = ['correct', 'present', 'absent'];
        return options[Math.floor(Math.random() * options.length)];
      }
      return r;
    });
  }

  // ---- Animate Reveal ----
  function animateReveal(row, guess, result, boardId = 'board') {
    const modeConfig = MODES[currentMode];
    const tiles = getTilesForRow(row, boardId);
    const flipDelay = getFlipDuration();
    let displayResult = modeConfig.isChaos ? chaosifyResult(result) : result;

    tiles.forEach((tile, i) => {
      setTimeout(() => {
        tile.classList.add('flip');

        // Halfway through flip, change colors
        setTimeout(() => {
          tile.classList.add(displayResult[i]);
          tile.textContent = guess[i];

          // Update keyboard colors (use real result, not chaos)
          updateKeyColor(guess[i], result[i]);
        }, flipDelay * 0.48);

        // Blind mode: fade letters after reveal
        if (modeConfig.isBlind) {
          setTimeout(() => {
            tile.classList.add('blind-fade');
          }, flipDelay + 500);
        }
      }, i * flipDelay);
    });
  }

  // ---- Win Animation ----
  function handleWin() {
    gameOver = true;
    gameWon = true;
    clearInterval(timerInterval);

    const tiles = getTilesForRow(currentRow);
    const bounceDelay = 100;
    tiles.forEach((tile, i) => {
      setTimeout(() => {
        tile.classList.add('bounce', 'glow');
      }, i * bounceDelay);
    });

    // Confetti!
    setTimeout(() => confetti.launch(3500), 400);

    // Win messages
    const messages = ['Genius!', 'Magnificent!', 'Impressive!', 'Splendid!', 'Great!', 'Phew!'];
    const msgIndex = Math.min(currentRow, messages.length - 1);

    // Stats
    stats.played++;
    stats.won++;
    stats.currentStreak++;
    stats.maxStreak = Math.max(stats.maxStreak, stats.currentStreak);
    const guessNum = currentRow + 1;
    if (!stats.distribution[guessNum]) stats.distribution[guessNum] = 0;
    stats.distribution[guessNum]++;
    saveStats();

    // Marathon: auto continue
    if (MODES[currentMode].isMarathon) {
      streak++;
      streakNum.textContent = streak;
      showToast(`${messages[msgIndex]} Streak: ${streak} 🔥`);
      setTimeout(() => newGame(), 2500);
      return;
    }

    setTimeout(() => {
      showGameOver(true, messages[msgIndex], guessNum);
    }, 1800);
  }

  // ---- Lose Handling ----
  function handleLose() {
    gameOver = true;
    gameWon = false;
    clearInterval(timerInterval);

    stats.played++;
    stats.currentStreak = 0;
    saveStats();

    // Marathon: show streak and reset
    if (MODES[currentMode].isMarathon) {
      showToast(`Game Over! Streak: ${streak} 🔥`);
      streak = 0;
      streakNum.textContent = 0;
      setTimeout(() => {
        showGameOver(false, 'Game Over!', null);
      }, 1200);
      return;
    }

    if (settings.keepTrying) {
      showGameOver(false, 'Out of guesses!', null, true);
    } else {
      showGameOver(false, 'Game Over!', null);
    }
  }

  // ---- Game Over Modal ----
  function showGameOver(won, title, guessCount, allowKeepTrying = false) {
    const modal = $('gameover-modal');
    $('gameover-icon').textContent = won ? '🎉' : '😔';
    $('gameover-title').textContent = title;

    if (won) {
      $('gameover-subtitle').innerHTML = `You got it in <strong>${guessCount}</strong> guess${guessCount > 1 ? 'es' : ''}`;
    } else {
      $('gameover-subtitle').textContent = 'Better luck next time!';
    }

    const wordDisplay = MODES[currentMode].isDuet
      ? `${targetWord} & ${targetWord2}`
      : targetWord;
    $('gameover-word').textContent = wordDisplay;

    // Keep trying button
    const keepBtn = $('keep-trying-btn');
    if (!won && (allowKeepTrying || settings.keepTrying)) {
      keepBtn.style.display = 'block';
    } else {
      keepBtn.style.display = 'none';
    }

    modal.classList.add('active');
  }

  // ---- Keep Trying ----
  function keepTrying() {
    const modal = $('gameover-modal');
    modal.classList.remove('active');
    gameOver = false;
    isKeepTryingActive = true;

    // Add extra rows
    const modeSettings = MODES[currentMode].setup(settings);
    currentRow++;
    addExtraRow(modeSettings.wordLength);

    showToast('Keep going! 💪');
  }

  function addExtraRow(cols) {
    const maxRow = boardEl.querySelectorAll('.tile').length / cols;
    const newRowCount = maxRow + 1;
    boardEl.style.gridTemplateRows = `repeat(${newRowCount}, var(--tile-size))`;
    for (let c = 0; c < cols; c++) {
      const tile = document.createElement('div');
      tile.className = 'tile';
      tile.dataset.row = maxRow;
      tile.dataset.col = c;
      boardEl.appendChild(tile);
    }
    // Scroll board into view
    boardEl.lastElementChild.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  // ---- Hard Mode Violation Check ----
  function checkHardModeViolation(guess) {
    for (let g = 0; g < guesses.length; g++) {
      const prev = guesses[g];
      const prevResult = evaluateGuess(prev, targetWord);

      for (let i = 0; i < prevResult.length; i++) {
        if (prevResult[i] === 'correct' && guess[i] !== prev[i]) {
          return `Position ${i + 1} must be ${prev[i]}`;
        }
        if (prevResult[i] === 'present' && !guess.includes(prev[i])) {
          return `Guess must contain ${prev[i]}`;
        }
      }
    }
    return null;
  }

  // ---- Absurd Mode: Dodge ----
  function absurdDodge(guess) {
    // Filter out words that would be fully correct
    absurdPossibleWords = absurdPossibleWords.filter(w => w !== guess);

    if (absurdPossibleWords.length > 0) {
      // Pick a word that gives the fewest greens
      let bestWord = absurdPossibleWords[0];
      let bestScore = Infinity;

      for (const candidate of absurdPossibleWords) {
        let greens = 0;
        for (let i = 0; i < guess.length; i++) {
          if (guess[i] === candidate[i]) greens++;
        }
        if (greens < bestScore) {
          bestScore = greens;
          bestWord = candidate;
        }
      }
      targetWord = bestWord;
    }
  }

  // ---- Keyboard Color Update ----
  function updateKeyColor(letter, state) {
    const key = keyboardEl.querySelector(`.key[data-key="${letter.toUpperCase()}"]`);
    if (!key) return;

    const priority = { 'correct': 3, 'present': 2, 'absent': 1 };
    const current = key.classList.contains('correct') ? 3 :
                    key.classList.contains('present') ? 2 :
                    key.classList.contains('absent') ? 1 : 0;

    if (priority[state] > current) {
      key.classList.remove('correct', 'present', 'absent');
      key.classList.add(state);
    }

    // Pop animation
    key.classList.add('pop');
    setTimeout(() => key.classList.remove('pop'), 200);
  }

  function resetKeyboard() {
    keyboardEl.querySelectorAll('.key').forEach(key => {
      key.classList.remove('correct', 'present', 'absent');
    });
  }

  // ---- Shake Animation ----
  function shakeRow(row) {
    const tiles = getTilesForRow(row);
    const wrapper = document.createElement('div');
    wrapper.style.display = 'contents';
    wrapper.classList.add('row-shake');
    // Just animate each tile
    tiles.forEach(tile => {
      tile.classList.add('row-shake');
      setTimeout(() => tile.classList.remove('row-shake'), 600);
    });
  }

  // ---- Toast ----
  function showToast(message, duration = 1800) {
    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.textContent = message;
    toastContainer.appendChild(toast);
    setTimeout(() => toast.remove(), duration + 500);
  }

  // ---- Timer UI ----
  function updateTimerUI() {
    timerFill.style.width = `${(timeLeft / settings.timerSeconds) * 100}%`;
    timerText.textContent = `${timeLeft}s`;
    if (timeLeft <= 10) {
      timerBar.classList.add('danger');
    } else {
      timerBar.classList.remove('danger');
    }
  }

  // ---- Flip Duration ----
  function getFlipDuration() {
    const speeds = { fast: 180, normal: 300, slow: 500, off: 0 };
    return speeds[settings.animSpeed] || 300;
  }

  // ---- Mode Badge ----
  function updateModeBadge(modeConfig, modeSettings) {
    const badge = $('mode-badge');
    badge.querySelector('.mode-badge-icon').textContent = modeConfig.emoji;
    modeBadgeText.textContent = modeConfig.name;
    modeBadgeInfo.textContent = modeConfig.desc(modeSettings);
  }

  // ---- Share Results ----
  function shareResults() {
    const modeConfig = MODES[currentMode];
    const modeSettings = modeConfig.setup(settings);
    let text = `Wordly (${modeConfig.name}) ${gameWon ? currentRow + 1 : 'X'}/${modeSettings.maxGuesses >= 99 ? '∞' : modeSettings.maxGuesses}\n\n`;

    guesses.forEach((guess, row) => {
      const result = evaluateGuess(guess, targetWord);
      const line = result.map(r => {
        if (settings.colorblind) {
          return r === 'correct' ? '🟧' : r === 'present' ? '🟦' : '⬛';
        }
        return r === 'correct' ? '🟩' : r === 'present' ? '🟨' : '⬛';
      }).join('');
      text += line + '\n';
    });

    text += '\nPlay at wordly.app';

    navigator.clipboard.writeText(text).then(() => {
      showToast('Copied to clipboard! 📋');
    }).catch(() => {
      showToast('Could not copy');
    });
  }

  // ---- Statistics ----
  function loadStats() {
    try {
      const saved = localStorage.getItem('wordly-stats');
      if (saved) return JSON.parse(saved);
    } catch (e) {}
    return { played: 0, won: 0, currentStreak: 0, maxStreak: 0, distribution: {} };
  }

  function saveStats() {
    localStorage.setItem('wordly-stats', JSON.stringify(stats));
  }

  function showStats() {
    $('stat-played').textContent = stats.played;
    $('stat-win-pct').textContent = stats.played > 0 ? Math.round((stats.won / stats.played) * 100) : 0;
    $('stat-streak').textContent = stats.currentStreak;
    $('stat-max-streak').textContent = stats.maxStreak;

    // Distribution
    const distEl = $('distribution');
    distEl.innerHTML = '';
    const maxDist = Math.max(1, ...Object.values(stats.distribution));

    for (let i = 1; i <= 10; i++) {
      const count = stats.distribution[i] || 0;
      if (i > 6 && count === 0) continue; // Only show extra rows if they have data

      const row = document.createElement('div');
      row.className = 'dist-row';

      const label = document.createElement('span');
      label.className = 'dist-label';
      label.textContent = i;

      const bar = document.createElement('div');
      bar.className = 'dist-bar';
      if (gameWon && currentRow + 1 === i) bar.classList.add('highlight');
      bar.style.width = `${Math.max(8, (count / maxDist) * 100)}%`;
      bar.textContent = count;

      row.appendChild(label);
      row.appendChild(bar);
      distEl.appendChild(row);
    }

    $('stats-modal').classList.add('active');
  }

  // ---- Settings ----
  function loadSettings() {
    try {
      const saved = localStorage.getItem('wordly-settings');
      if (saved) settings = { ...DEFAULT_SETTINGS, ...JSON.parse(saved) };
    } catch (e) {}
  }

  function saveSettings() {
    localStorage.setItem('wordly-settings', JSON.stringify(settings));
  }

  function applyTheme() {
    document.documentElement.setAttribute('data-theme', settings.theme);
    document.documentElement.setAttribute('data-colorblind', settings.colorblind);
    document.documentElement.setAttribute('data-anim', settings.animSpeed);
  }

  function syncSettingsUI() {
    $('length-value').textContent = settings.wordLength;
    $('guesses-value').textContent = settings.maxGuesses >= 99 ? '∞' : settings.maxGuesses;
    $('timer-value').textContent = settings.timerSeconds;
    $('real-words-toggle').checked = settings.realWords;
    $('keep-trying-toggle').checked = settings.keepTrying;
    $('strict-guesses-toggle').checked = settings.strictGuesses;
    $('hint-toggle').checked = settings.showHint;
    $('colorblind-toggle').checked = settings.colorblind;
    $('anim-speed').value = settings.animSpeed;

    // Theme buttons
    document.querySelectorAll('.theme-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.theme === settings.theme);
    });
  }

  // ---- Help ----
  function showHelpOnFirstVisit() {
    if (!localStorage.getItem('wordly-visited')) {
      localStorage.setItem('wordly-visited', 'true');
      setTimeout(() => $('help-modal').classList.add('active'), 500);
    }
  }

  // ---- Close Modals ----
  function closeAllModals() {
    document.querySelectorAll('.modal').forEach(m => m.classList.remove('active'));
    $('overlay').classList.remove('active');
    $('side-menu').classList.remove('active');
  }

  // ---- Event Listeners ----
  function setupEventListeners() {
    // Physical keyboard
    document.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (document.querySelector('.modal.active') || $('side-menu').classList.contains('active')) return;

      if (e.key === 'Enter') handleKeyPress('Enter');
      else if (e.key === 'Backspace') handleKeyPress('Backspace');
      else if (/^[a-zA-Z]$/.test(e.key)) handleKeyPress(e.key.toUpperCase());
    });

    // Virtual keyboard
    keyboardEl.addEventListener('click', (e) => {
      const key = e.target.closest('.key');
      if (key) handleKeyPress(key.dataset.key);
    });

    // Menu toggle
    $('menu-btn').addEventListener('click', () => {
      $('side-menu').classList.add('active');
      $('overlay').classList.add('active');
    });
    $('close-menu-btn').addEventListener('click', () => {
      $('side-menu').classList.remove('active');
      $('overlay').classList.remove('active');
    });
    $('overlay').addEventListener('click', () => {
      $('side-menu').classList.remove('active');
      $('overlay').classList.remove('active');
    });

    // Mode selection
    $('mode-list').addEventListener('click', (e) => {
      const card = e.target.closest('.mode-card');
      if (!card) return;
      const mode = card.dataset.mode;
      document.querySelectorAll('.mode-card').forEach(c => c.classList.remove('active'));
      card.classList.add('active');
      currentMode = mode;
      if (mode === 'custom') {
        $('side-menu').classList.remove('active');
        $('overlay').classList.remove('active');
        syncSettingsUI();
        $('settings-modal').classList.add('active');
        return;
      }
      newGame();
      $('side-menu').classList.remove('active');
      $('overlay').classList.remove('active');
    });

    // Settings button
    $('settings-btn').addEventListener('click', () => {
      syncSettingsUI();
      $('settings-modal').classList.add('active');
    });

    // Stats button
    $('stats-btn').addEventListener('click', () => showStats());

    // Close modals
    document.querySelectorAll('.modal-close').forEach(btn => {
      btn.addEventListener('click', () => {
        const modalId = btn.dataset.close;
        if (modalId) $(modalId).classList.remove('active');
      });
    });
    document.querySelectorAll('.modal-backdrop').forEach(backdrop => {
      backdrop.addEventListener('click', () => {
        backdrop.parentElement.classList.remove('active');
      });
    });

    // Settings controls
    $('length-down').addEventListener('click', () => {
      settings.wordLength = Math.max(2, settings.wordLength - 1);
      $('length-value').textContent = settings.wordLength;
    });
    $('length-up').addEventListener('click', () => {
      settings.wordLength = Math.min(20, settings.wordLength + 1);
      $('length-value').textContent = settings.wordLength;
    });
    $('guesses-down').addEventListener('click', () => {
      if (settings.maxGuesses >= 99) { settings.maxGuesses = 10; }
      else { settings.maxGuesses = Math.max(4, settings.maxGuesses - 1); }
      $('guesses-value').textContent = settings.maxGuesses >= 99 ? '∞' : settings.maxGuesses;
    });
    $('guesses-up').addEventListener('click', () => {
      if (settings.maxGuesses >= 10) { settings.maxGuesses = 99; }
      else { settings.maxGuesses = Math.min(10, settings.maxGuesses + 1); }
      $('guesses-value').textContent = settings.maxGuesses >= 99 ? '∞' : settings.maxGuesses;
    });
    $('timer-down').addEventListener('click', () => {
      settings.timerSeconds = Math.max(10, settings.timerSeconds - 10);
      $('timer-value').textContent = settings.timerSeconds;
    });
    $('timer-up').addEventListener('click', () => {
      settings.timerSeconds = Math.min(300, settings.timerSeconds + 10);
      $('timer-value').textContent = settings.timerSeconds;
    });

    // Toggles
    $('real-words-toggle').addEventListener('change', (e) => settings.realWords = e.target.checked);
    $('keep-trying-toggle').addEventListener('change', (e) => settings.keepTrying = e.target.checked);
    $('strict-guesses-toggle').addEventListener('change', (e) => settings.strictGuesses = e.target.checked);
    $('hint-toggle').addEventListener('change', (e) => settings.showHint = e.target.checked);
    $('colorblind-toggle').addEventListener('change', (e) => {
      settings.colorblind = e.target.checked;
      applyTheme();
    });
    $('anim-speed').addEventListener('change', (e) => {
      settings.animSpeed = e.target.value;
      applyTheme();
    });

    // Theme buttons
    document.querySelectorAll('.theme-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.theme-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        settings.theme = btn.dataset.theme;
        applyTheme();
      });
    });

    // Apply settings
    $('apply-settings').addEventListener('click', () => {
      saveSettings();
      applyTheme();
      $('settings-modal').classList.remove('active');
      newGame();
      showToast('Settings applied! 🎮');
    });

    // Game over buttons
    $('play-again-btn').addEventListener('click', () => {
      $('gameover-modal').classList.remove('active');
      newGame();
    });
    $('keep-trying-btn').addEventListener('click', () => {
      keepTrying();
    });
    $('share-result-btn').addEventListener('click', () => shareResults());
    $('share-btn').addEventListener('click', () => shareResults());

    // Reset stats
    $('reset-stats-btn').addEventListener('click', () => {
      if (confirm('Reset all statistics?')) {
        stats = { played: 0, won: 0, currentStreak: 0, maxStreak: 0, distribution: {} };
        saveStats();
        showStats();
        showToast('Stats reset');
      }
    });

    // Logo click: help
    document.querySelector('.logo').addEventListener('click', () => {
      $('help-modal').classList.add('active');
    });

    // Mode badge click: open menu
    modeBadge.addEventListener('click', () => {
      $('side-menu').classList.add('active');
      $('overlay').classList.add('active');
    });
  }

  // ---- Start ----
  init();
})();
