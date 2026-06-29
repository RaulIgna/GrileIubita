/* ==========================================================================
   STATE & AUDIO SYNTHESIZER
   ========================================================================== */

const AudioSynth = {
  ctx: null,
  enabled: true,
  init() {
    if (!this.ctx) {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    }
  },
  playClick() {
    if (!this.enabled) return;
    this.init();
    try {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.type = 'sine';
      osc.frequency.setValueAtTime(600, this.ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(100, this.ctx.currentTime + 0.05);
      gain.gain.setValueAtTime(0.03, this.ctx.currentTime);
      gain.gain.linearRampToValueAtTime(0, this.ctx.currentTime + 0.05);
      osc.start();
      osc.stop(this.ctx.currentTime + 0.05);
    } catch (e) { console.warn(e); }
  },
  playSuccess() {
    if (!this.enabled) return;
    this.init();
    try {
      const t = this.ctx.currentTime;
      const notes = [523.25, 659.25, 783.99, 1046.50]; // C5, E5, G5, C6
      notes.forEach((freq, i) => {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, t + i * 0.08);
        gain.gain.setValueAtTime(0, t + i * 0.08);
        gain.gain.linearRampToValueAtTime(0.08, t + i * 0.08 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, t + i * 0.08 + 0.25);
        osc.start(t + i * 0.08);
        osc.stop(t + i * 0.08 + 0.3);
      });
    } catch (e) { console.warn(e); }
  },
  playFail() {
    if (!this.enabled) return;
    this.init();
    try {
      const t = this.ctx.currentTime;
      const osc1 = this.ctx.createOscillator();
      const osc2 = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      
      osc1.connect(gain);
      osc2.connect(gain);
      gain.connect(this.ctx.destination);
      
      osc1.type = 'sawtooth';
      osc2.type = 'triangle';
      
      osc1.frequency.setValueAtTime(180, t);
      osc1.frequency.linearRampToValueAtTime(90, t + 0.35);
      osc2.frequency.setValueAtTime(183, t);
      osc2.frequency.linearRampToValueAtTime(91, t + 0.35);
      
      gain.gain.setValueAtTime(0.08, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      
      osc1.start(t);
      osc2.start(t);
      osc1.stop(t + 0.4);
      osc2.stop(t + 0.4);
    } catch (e) { console.warn(e); }
  },
  playBookmark() {
    if (!this.enabled) return;
    this.init();
    try {
      const t = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, t);
      osc.frequency.exponentialRampToValueAtTime(1760, t + 0.12);
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(0.06, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
      osc.start(t);
      osc.stop(t + 0.2);
    } catch (e) { console.warn(e); }
  }
};

/* ==========================================================================
   APP STATE
   ========================================================================== */

let allQuestions = [];          // Loaded from questions.json
let currentQuiz = [];           // Questions in the active session
let currentIdx = 0;             // Current question pointer
let userAnswers = [];           // User selections (indices match currentQuiz)
let bookmarkedIds = new Set();  // Set of question numbers
let mistakesStats = {};         // Map: question number -> mistakes count
let completedCount = 0;         // Stat: total answered questions history
let quizMode = 'study';         // 'study' or 'simulation' or 'bookmarks' or 'mistakes'
let timerInterval = null;
let secondsElapsed = 0;
let soundEnabled = true;

// Active Theme state (dark-theme, light-theme, cozy-theme)
const themes = ['dark-theme', 'light-theme', 'cozy-theme'];
let activeThemeIdx = 0;

/* ==========================================================================
   DOM ELEMENTS
   ========================================================================== */

const screens = {
  welcome: document.getElementById('screen-welcome'),
  quiz: document.getElementById('screen-quiz'),
  results: document.getElementById('screen-results')
};

const stats = {
  totalQuestions: document.getElementById('stats-total-questions'),
  answeredPct: document.getElementById('stats-answered-percentage'),
  bookmarkedCount: document.getElementById('stats-bookmarked-count')
};

const quizUI = {
  timerContainer: document.getElementById('quiz-timer-container'),
  timerValue: document.getElementById('quiz-timer-value'),
  currentNum: document.getElementById('current-question-num'),
  totalNum: document.getElementById('total-questions-num'),
  bookmarkBtn: document.getElementById('btn-bookmark'),
  progressFill: document.getElementById('quiz-progress-fill'),
  questionTag: document.getElementById('question-id-tag'),
  questionText: document.getElementById('question-text'),
  answersList: document.getElementById('answers-list'),
  feedbackPanel: document.getElementById('feedback-panel'),
  feedbackBadge: document.getElementById('feedback-badge'),
  feedbackMsg: document.getElementById('feedback-message'),
  btnPrev: document.getElementById('btn-prev-question'),
  btnNext: document.getElementById('btn-next-question'),
  btnSubmit: document.getElementById('btn-submit-exam'),
  btnShowGrid: document.getElementById('btn-show-grid')
};

const resultsUI = {
  subtitle: document.getElementById('results-subtitle'),
  ringBar: document.getElementById('results-ring-bar'),
  scorePercent: document.getElementById('results-score-percent'),
  scoreFraction: document.getElementById('results-score-fraction'),
  statCorrect: document.getElementById('results-stat-correct'),
  statWrong: document.getElementById('results-stat-wrong'),
  statUnanswered: document.getElementById('results-stat-unanswered'),
  statTime: document.getElementById('results-stat-time'),
  btnRetry: document.getElementById('btn-results-retry'),
  btnRetryWrong: document.getElementById('btn-results-retry-wrong'),
  btnHome: document.getElementById('btn-results-home'),
  reviewContainer: document.getElementById('review-list-container'),
  cntAll: document.getElementById('cnt-filter-all'),
  cntCorrect: document.getElementById('cnt-filter-correct'),
  cntWrong: document.getElementById('cnt-filter-wrong'),
  cntUnanswered: document.getElementById('cnt-filter-unanswered')
};

const gridModal = {
  overlay: document.getElementById('grid-modal'),
  container: document.getElementById('question-grid-container'),
  btnClose: document.getElementById('btn-close-grid')
};

/* ==========================================================================
   INITIALIZATION
   ========================================================================== */

document.addEventListener('DOMContentLoaded', () => {
  loadLocalStorage();
  fetchQuestions();
  setupEventListeners();
  applyTheme();
  updateDashboardStats();
});

// Toast notification helper
function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  
  let icon = '';
  if (type === 'success') {
    icon = `<svg viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="2.5" fill="none"><polyline points="20 6 9 17 4 12"></polyline></svg>`;
  } else if (type === 'error') {
    icon = `<svg viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="2.5" fill="none"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>`;
  } else {
    icon = `<svg viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="2.5" fill="none"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line></svg>`;
  }

  toast.innerHTML = `${icon}<span>${message}</span>`;
  container.appendChild(toast);
  
  setTimeout(() => toast.classList.add('show'), 10);
  
  setTimeout(() => {
    toast.classList.remove('show');
    setTimeout(() => toast.remove(), 300);
  }, 3500);
}

// Fetch questions from local questions.json
function fetchQuestions() {
  fetch('questions.json')
    .then(res => {
      if (!res.ok) throw new Error('Nu s-a putut citi fisierul JSON');
      return res.json();
    })
    .then(data => {
      // Map data and ensure valid structure
      allQuestions = data.map((q, idx) => ({
        number: typeof q.number === 'number' ? q.number : idx,
        question: q.question || 'Întrebare lipsă',
        answers: Array.isArray(q.answers) ? q.answers : [],
        correct_answer: typeof q.correct_answer === 'number' ? q.correct_answer : 0
      }));
      updateDashboardStats();
      updateLockStates();
    })
    .catch(err => {
      console.error(err);
      showCORSFallback();
    });
}

// Shows file uploader if CORS fetch fails (running on file:// protocol)
function showCORSFallback() {
  const welcomeHero = document.querySelector('.welcome-hero');
  if (!welcomeHero) return;

  const fallbackDiv = document.createElement('div');
  fallbackDiv.className = 'stat-card';
  fallbackDiv.style.flexDirection = 'column';
  fallbackDiv.style.alignItems = 'stretch';
  fallbackDiv.style.marginTop = '20px';
  fallbackDiv.style.border = '1px solid var(--color-warning-border)';
  fallbackDiv.style.backgroundColor = 'var(--color-warning-bg)';
  fallbackDiv.innerHTML = `
    <div style="display: flex; gap: 12px; align-items: center; margin-bottom: 12px;">
      <div class="stat-icon yellow" style="min-width: 48px;">
        <svg viewBox="0 0 24 24" width="24" height="24" stroke="currentColor" stroke-width="2" fill="none">
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
          <polyline points="17 8 12 3 7 8"></polyline>
          <line x1="12" y1="3" x2="12" y2="15"></line>
        </svg>
      </div>
      <div>
        <h4 style="font-weight: 700; color: var(--color-warning);">Problemă de securitate locală (CORS)</h4>
        <p style="font-size: 13px; color: var(--text-secondary); margin: 0;">Pentru a rula local direct, încarcă fișierul <strong>questions.json</strong> din folderul proiectului folosind butonul de mai jos:</p>
      </div>
    </div>
    <div style="position: relative;">
      <input type="file" id="file-json-loader" accept=".json" style="position: absolute; width: 100%; height: 100%; opacity: 0; cursor: pointer;">
      <button class="btn btn-outline" style="width: 100%; border-color: var(--color-warning-border); color: var(--color-warning);">Alege questions.json</button>
    </div>
  `;
  welcomeHero.appendChild(fallbackDiv);

  const fileInput = document.getElementById('file-json-loader');
  fileInput.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const data = JSON.parse(event.target.result);
        allQuestions = data.map((q, idx) => ({
          number: typeof q.number === 'number' ? q.number : idx,
          question: q.question || 'Întrebare lipsă',
          answers: Array.isArray(q.answers) ? q.answers : [],
          correct_answer: typeof q.correct_answer === 'number' ? q.correct_answer : 0
        }));
        fallbackDiv.remove();
        showToast('Întrebările au fost încărcate cu succes!', 'success');
        updateDashboardStats();
        updateLockStates();
      } catch (err) {
        showToast('Fișierul JSON nu este valid!', 'error');
      }
    };
    reader.readAsText(file);
  });
}

/* ==========================================================================
   LOCALSTORAGE & THEME STUFF
   ========================================================================== */

function loadLocalStorage() {
  try {
    bookmarkedIds = new Set(JSON.parse(localStorage.getItem('ig_bookmarks') || '[]'));
    mistakesStats = JSON.parse(localStorage.getItem('ig_mistakes') || '{}');
    completedCount = parseInt(localStorage.getItem('ig_completed_count') || '0', 10);
    soundEnabled = localStorage.getItem('ig_sound_enabled') !== 'false';
    
    const savedTheme = localStorage.getItem('ig_theme') || 'dark-theme';
    activeThemeIdx = themes.indexOf(savedTheme);
    if (activeThemeIdx === -1) activeThemeIdx = 0;

    updateSoundIcons();
  } catch (e) {
    console.error('Eroare la citirea din LocalStorage:', e);
  }
}

function saveLocalStorage() {
  try {
    localStorage.setItem('ig_bookmarks', JSON.stringify([...bookmarkedIds]));
    localStorage.setItem('ig_mistakes', JSON.stringify(mistakesStats));
    localStorage.setItem('ig_completed_count', completedCount.toString());
    localStorage.setItem('ig_sound_enabled', soundEnabled.toString());
    localStorage.setItem('ig_theme', themes[activeThemeIdx]);
  } catch (e) {
    console.error('Eroare la salvarea în LocalStorage:', e);
  }
}

function applyTheme() {
  document.body.className = themes[activeThemeIdx];
  const sunIcon = document.querySelector('.sun-icon');
  const moonIcon = document.querySelector('.moon-icon');
  
  if (themes[activeThemeIdx] === 'light-theme') {
    sunIcon.classList.remove('hidden');
    moonIcon.classList.add('hidden');
  } else {
    sunIcon.classList.add('hidden');
    moonIcon.classList.remove('hidden');
  }
}

function updateSoundIcons() {
  const onIcon = document.querySelector('.sound-on-icon');
  const offIcon = document.querySelector('.sound-off-icon');
  if (soundEnabled) {
    onIcon.classList.remove('hidden');
    offIcon.classList.add('hidden');
  } else {
    onIcon.classList.add('hidden');
    offIcon.classList.remove('hidden');
  }
}

function updateDashboardStats() {
  stats.totalQuestions.textContent = allQuestions.length || '-';
  stats.bookmarkedCount.textContent = bookmarkedIds.size;
  
  if (allQuestions.length > 0) {
    const answeredPercentage = Math.min(100, Math.round((completedCount / allQuestions.length) * 100));
    stats.answeredPct.textContent = `${answeredPercentage}%`;
  } else {
    stats.answeredPct.textContent = '0%';
  }
}

// Lock/Unlock bookmark and mistake modes based on data availability
function updateLockStates() {
  const bookmarkCard = document.getElementById('mode-bookmarks');
  const mistakesCard = document.getElementById('mode-mistakes');
  
  if (bookmarkedIds.size > 0) {
    bookmarkCard.classList.remove('locked');
  } else {
    bookmarkCard.classList.add('locked');
  }

  const activeMistakes = Object.values(mistakesStats).filter(c => c > 0).length;
  if (activeMistakes > 0) {
    mistakesCard.classList.remove('locked');
  } else {
    mistakesCard.classList.add('locked');
  }
}

/* ==========================================================================
   QUIZ ENGINE
   ========================================================================== */

function changeScreen(screenName) {
  Object.keys(screens).forEach(key => {
    if (key === screenName) {
      screens[key].classList.add('active');
    } else {
      screens[key].classList.remove('active');
    }
  });
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function startQuiz(mode, customQuestions = null) {
  if (allQuestions.length === 0) {
    showToast('Încă se încarcă întrebările sau nu s-a putut citi fișierul.', 'error');
    return;
  }

  AudioSynth.playClick();
  quizMode = mode;
  currentIdx = 0;
  
  if (customQuestions) {
    currentQuiz = customQuestions;
  } else if (mode === 'study') {
    // Practice mode goes through all questions, shuffled questions & answers
    currentQuiz = prepareShuffledQuiz(allQuestions);
  } else if (mode === 'simulation') {
    // Exam mode pulls dynamic set of random questions
    const countSelect = document.getElementById('sim-question-count');
    const count = parseInt(countSelect.value, 10) || 30;
    currentQuiz = getRandomQuestions(count);
  } else if (mode === 'bookmarks') {
    // Study only bookmarked questions
    currentQuiz = allQuestions.filter(q => bookmarkedIds.has(q.number));
    if (currentQuiz.length === 0) {
      showToast('Nu ai întrebări salvate!', 'warning');
      return;
    }
  } else if (mode === 'mistakes') {
    // Retry wrong answers
    currentQuiz = allQuestions.filter(q => mistakesStats[q.number] && mistakesStats[q.number] > 0);
    if (currentQuiz.length === 0) {
      showToast('Nu ai greșeli de corectat!', 'warning');
      return;
    }
  }

  userAnswers = new Array(currentQuiz.length).fill(null);
  
  // Set up screen state
  quizUI.totalNum.textContent = currentQuiz.length;
  
  // Timer for simulation mode
  if (mode === 'simulation') {
    quizUI.timerContainer.classList.remove('hidden');
    startTimer(30 * 60); // 30 minutes
    quizUI.btnSubmit.style.display = 'inline-flex';
    quizUI.btnNext.style.display = 'inline-flex';
  } else {
    quizUI.timerContainer.classList.add('hidden');
    stopTimer();
    quizUI.btnSubmit.style.display = 'none';
    quizUI.btnNext.style.display = 'inline-flex';
  }

  changeScreen('quiz');
  renderQuestion();
}

function getRandomQuestions(num) {
  const shuffled = [...allQuestions].sort(() => 0.5 - Math.random());
  return shuffled.slice(0, Math.min(num, shuffled.length));
}

function prepareShuffledQuiz(questions) {
  // Deep copy/clone to avoid mutating the original allQuestions objects
  const cloned = questions.map(q => {
    const clonedQ = {
      ...q,
      answers: [...q.answers]
    };
    
    // Create indexed answers to track correct answer index after shuffling
    const indexed = clonedQ.answers.map((ans, idx) => ({
      ans,
      isCorrect: idx === clonedQ.correct_answer
    }));
    
    // Shuffle the answers using Fisher-Yates
    for (let i = indexed.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [indexed[i], indexed[j]] = [indexed[j], indexed[i]];
    }
    
    clonedQ.answers = indexed.map(item => item.ans);
    clonedQ.correct_answer = indexed.findIndex(item => item.isCorrect);
    return clonedQ;
  });

  // Shuffle the questions order using Fisher-Yates
  for (let i = cloned.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [cloned[i], cloned[j]] = [cloned[j], cloned[i]];
  }
  
  return cloned;
}

function renderQuestion() {
  const question = currentQuiz[currentIdx];
  if (!question) return;

  // Question navigation details
  quizUI.currentNum.textContent = currentIdx + 1;
  quizUI.questionTag.textContent = `Grila #${question.number}`;
  quizUI.questionText.textContent = question.question;
  
  // Bookmark button sync
  if (bookmarkedIds.has(question.number)) {
    quizUI.bookmarkBtn.classList.add('active');
    quizUI.bookmarkBtn.querySelector('span').textContent = 'Salvată';
  } else {
    quizUI.bookmarkBtn.classList.remove('active');
    quizUI.bookmarkBtn.querySelector('span').textContent = 'Salvează';
  }

  // Progress Fill updating
  const percent = Math.round((currentIdx / currentQuiz.length) * 100);
  quizUI.progressFill.style.width = `${percent}%`;

  // Render Answers
  quizUI.answersList.innerHTML = '';
  quizUI.feedbackPanel.classList.add('hidden');
  
  const alpha = ['A', 'B', 'C'];
  const userAns = userAnswers[currentIdx];
  const isAnswered = userAns !== null;

  question.answers.forEach((ans, idx) => {
    const opt = document.createElement('div');
    opt.className = 'answer-option';
    
    // Add letters A, B, C
    const letter = alpha[idx] || '?';
    opt.innerHTML = `<span class="option-badge">${letter}</span>${ans}`;
    
    // Styles for selected/correct/incorrect states
    if (quizMode === 'simulation') {
      if (userAns === idx) {
        opt.classList.add('selected');
      }
    } else {
      // In Practice mode, we immediately show answers if they clicked
      if (isAnswered) {
        if (idx === question.correct_answer) {
          opt.classList.add('correct');
        } else if (userAns === idx) {
          opt.classList.add('incorrect');
        }
      }
    }

    // Attach click event
    opt.addEventListener('click', () => selectAnswer(idx));
    quizUI.answersList.appendChild(opt);
  });

  // Display feedback if answered in Practice mode
  if (quizMode !== 'simulation' && isAnswered) {
    showInstantFeedback(userAns === question.correct_answer);
  }

  // Update navigation buttons disable state
  quizUI.btnPrev.disabled = currentIdx === 0;
  
  // If it's the last question, Next becomes disabled (or submits in simulation)
  if (currentIdx === currentQuiz.length - 1) {
    if (quizMode === 'simulation') {
      quizUI.btnNext.style.display = 'none';
    } else {
      quizUI.btnNext.disabled = true;
    }
  } else {
    quizUI.btnNext.disabled = false;
    quizUI.btnNext.style.display = 'inline-flex';
  }
}

function selectAnswer(ansIndex) {
  const question = currentQuiz[currentIdx];
  const previousAnswer = userAnswers[currentIdx];

  // If already answered in Practice mode, don't allow re-answering
  if (quizMode !== 'simulation' && previousAnswer !== null) return;

  userAnswers[currentIdx] = ansIndex;
  AudioSynth.playClick();

  if (quizMode === 'simulation') {
    // Just highlight option and update state
    const options = quizUI.answersList.querySelectorAll('.answer-option');
    options.forEach((opt, idx) => {
      if (idx === ansIndex) opt.classList.add('selected');
      else opt.classList.remove('selected');
    });
  } else {
    // Practice / Bookmarks / Mistakes mode (Immediate Feedback)
    const isCorrect = ansIndex === question.correct_answer;
    
    // Track stats
    if (isCorrect) {
      AudioSynth.playSuccess();
      completedCount++;
      // Clear mistake if they got it right in mistakes mode
      if (mistakesStats[question.number]) {
        mistakesStats[question.number] = Math.max(0, mistakesStats[question.number] - 1);
      }
    } else {
      AudioSynth.playFail();
      mistakesStats[question.number] = (mistakesStats[question.number] || 0) + 1;
    }
    
    saveLocalStorage();
    updateDashboardStats();
    updateLockStates();

    // Rerender question with feedback highlights
    renderQuestion();

    // In practice modes, auto-advance on correct answers after a delay
    if (isCorrect && currentIdx < currentQuiz.length - 1) {
      setTimeout(() => {
        if (currentIdx < currentQuiz.length - 1 && userAnswers[currentIdx] !== null) {
          nextQuestion();
        }
      }, 1400);
    }
  }
}

function showInstantFeedback(isCorrect) {
  quizUI.feedbackPanel.classList.remove('hidden');
  if (isCorrect) {
    quizUI.feedbackPanel.className = 'feedback-panel correct';
    quizUI.feedbackBadge.textContent = 'Corect!';
    quizUI.feedbackMsg.textContent = 'Felicitări, ai ales răspunsul corect!';
  } else {
    quizUI.feedbackPanel.className = 'feedback-panel incorrect';
    quizUI.feedbackBadge.textContent = 'Greșit!';
    quizUI.feedbackMsg.textContent = 'Din păcate, varianta selectată nu este cea corectă. Revizuiește opțiunea marcată cu verde.';
  }
}

function nextQuestion() {
  if (currentIdx < currentQuiz.length - 1) {
    currentIdx++;
    renderQuestion();
  }
}

function prevQuestion() {
  if (currentIdx > 0) {
    currentIdx--;
    renderQuestion();
  }
}

/* ==========================================================================
   TIMER UTILITIES
   ========================================================================== */

function startTimer(durationSeconds) {
  secondsElapsed = 0;
  const timeLimit = durationSeconds;
  updateTimerUI(timeLimit);
  
  clearInterval(timerInterval);
  timerInterval = setInterval(() => {
    secondsElapsed++;
    const remaining = timeLimit - secondsElapsed;
    updateTimerUI(remaining);

    if (remaining <= 60) {
      quizUI.timerContainer.classList.add('warning');
    }

    if (remaining <= 0) {
      stopTimer();
      showToast('Timpul a expirat! Testul a fost trimis automat.', 'error');
      finishQuiz();
    }
  }, 1000);
}

function stopTimer() {
  clearInterval(timerInterval);
}

function updateTimerUI(seconds) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  quizUI.timerValue.textContent = `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}

/* ==========================================================================
   RESULTS CALCULATION & SCREEN
   ========================================================================== */

function finishQuiz() {
  stopTimer();
  AudioSynth.playClick();
  
  let correctCount = 0;
  let wrongCount = 0;
  let unansweredCount = 0;

  // Calculate scores
  currentQuiz.forEach((q, idx) => {
    const userAns = userAnswers[idx];
    if (userAns === null) {
      unansweredCount++;
    } else if (userAns === q.correct_answer) {
      correctCount++;
      completedCount++;
    } else {
      wrongCount++;
      // Save mistake history
      mistakesStats[q.number] = (mistakesStats[q.number] || 0) + 1;
    }
  });

  saveLocalStorage();
  updateDashboardStats();
  updateLockStates();

  const total = currentQuiz.length;
  const percent = total > 0 ? Math.round((correctCount / total) * 100) : 0;

  // Sound feedback based on score
  if (percent >= 70) {
    AudioSynth.playSuccess();
    resultsUI.subtitle.textContent = `Excelent! Ai promovat testul cu brio.`;
  } else {
    AudioSynth.playFail();
    resultsUI.subtitle.textContent = `Mai ai de învățat. Continuă să exersezi!`;
  }

  // Update Results UI numbers
  resultsUI.scorePercent.textContent = `${percent}%`;
  resultsUI.scoreFraction.textContent = `${correctCount} / ${total}`;
  resultsUI.statCorrect.textContent = correctCount;
  resultsUI.statWrong.textContent = wrongCount;
  resultsUI.statUnanswered.textContent = unansweredCount;
  
  // Format time spent
  const minutes = Math.floor(secondsElapsed / 60);
  const seconds = secondsElapsed % 60;
  resultsUI.statTime.textContent = quizMode === 'simulation' ? `${minutes}m ${seconds}s` : 'Fără limită';

  // Toggle "retry mistakes" button if mistakes exist
  if (wrongCount > 0) {
    resultsUI.btnRetryWrong.style.display = 'inline-flex';
  } else {
    resultsUI.btnRetryWrong.style.display = 'none';
  }

  // Animate progress circle svg ring
  const circleRadius = 75;
  const circumference = 2 * Math.PI * circleRadius;
  const strokeOffset = circumference - (percent / 100) * circumference;
  resultsUI.ringBar.style.strokeDashoffset = strokeOffset;

  // Render review questions list
  renderReviewList('all');

  changeScreen('results');
}

function renderReviewList(filter = 'all') {
  resultsUI.reviewContainer.innerHTML = '';
  
  let matchCount = 0;
  let cAll = 0, cCorrect = 0, cWrong = 0, cUnanswered = 0;

  currentQuiz.forEach((q, idx) => {
    const userAns = userAnswers[idx];
    const isCorrect = userAns === q.correct_answer;
    const isUnanswered = userAns === null;
    
    // Categorize
    if (isUnanswered) cUnanswered++;
    else if (isCorrect) cCorrect++;
    else cWrong++;
    cAll++;

    // Apply Filter
    if (filter === 'correct' && (!isCorrect || isUnanswered)) return;
    if (filter === 'wrong' && (isCorrect || isUnanswered)) return;
    if (filter === 'unanswered' && !isUnanswered) return;

    matchCount++;
    const card = document.createElement('div');
    card.className = `review-card ${isUnanswered ? 'unanswered' : isCorrect ? 'correct' : 'wrong'}`;
    
    let statusLabel = 'Necompletat';
    if (!isUnanswered) {
      statusLabel = isCorrect ? 'Corect' : 'Greșit';
    }

    card.innerHTML = `
      <div class="review-card-header">
        <span class="review-card-id">Grila #${q.number}</span>
        <span class="review-card-status">${statusLabel}</span>
      </div>
      <p class="review-question-text">${q.question}</p>
      <div class="review-answers">
        ${q.answers.map((ans, aIdx) => {
          let extraClass = '';
          if (aIdx === q.correct_answer) {
            extraClass = 'correct';
          } else if (userAns === aIdx) {
            extraClass = 'user-wrong';
          }
          return `<div class="review-answer-item ${extraClass}">${ans}</div>`;
        }).join('')}
      </div>
    `;
    resultsUI.reviewContainer.appendChild(card);
  });

  // Update Filters counts
  resultsUI.cntAll.textContent = cAll;
  resultsUI.cntCorrect.textContent = cCorrect;
  resultsUI.cntWrong.textContent = cWrong;
  resultsUI.cntUnanswered.textContent = cUnanswered;

  if (matchCount === 0) {
    resultsUI.reviewContainer.innerHTML = `<div style="text-align: center; color: var(--text-muted); padding: 20px;">Nicio întrebare nu corespunde filtrului selectat.</div>`;
  }
}

/* ==========================================================================
   NAVIGATION MODAL (ALL QUESTIONS GRID)
   ========================================================================== */

function openNavigationModal() {
  AudioSynth.playClick();
  gridModal.container.innerHTML = '';
  
  currentQuiz.forEach((q, idx) => {
    const cell = document.createElement('div');
    cell.className = 'grid-cell';
    cell.textContent = idx + 1;
    
    // Highlight states
    if (idx === currentIdx) {
      cell.classList.add('current');
    } else {
      const userAns = userAnswers[idx];
      if (userAns !== null) {
        if (quizMode === 'simulation') {
          cell.classList.add('answered-filled');
        } else {
          const isCorrect = userAns === q.correct_answer;
          cell.classList.add(isCorrect ? 'answered-correct' : 'answered-wrong');
        }
      }
    }

    cell.addEventListener('click', () => {
      currentIdx = idx;
      renderQuestion();
      closeNavigationModal();
    });
    
    gridModal.container.appendChild(cell);
  });

  gridModal.overlay.classList.add('active');
}

function closeNavigationModal() {
  gridModal.overlay.classList.remove('active');
}

/* ==========================================================================
   EVENT LISTENERS SETUP
   ========================================================================== */

function setupEventListeners() {
  // Brand Logo Click goes back home safely
  document.getElementById('btn-go-home').addEventListener('click', () => {
    AudioSynth.playClick();
    if (screens.quiz.classList.contains('active') && quizMode === 'simulation') {
      if (confirm('Ești sigur că vrei să părăsești examenul? Progresul actual va fi pierdut.')) {
        stopTimer();
        changeScreen('welcome');
      }
    } else {
      changeScreen('welcome');
    }
  });

  // Sound Toggle
  document.getElementById('btn-toggle-sound').addEventListener('click', () => {
    soundEnabled = !soundEnabled;
    updateSoundIcons();
    saveLocalStorage();
    if (soundEnabled) {
      AudioSynth.playClick();
      showToast('Efecte sonore activate', 'success');
    } else {
      showToast('Efecte sonore dezactivate', 'info');
    }
  });

  // Theme Toggle (Dark -> Light -> Cozy)
  document.getElementById('btn-toggle-theme').addEventListener('click', () => {
    activeThemeIdx = (activeThemeIdx + 1) % themes.length;
    applyTheme();
    saveLocalStorage();
    AudioSynth.playClick();
    
    let friendlyName = 'Dark Mode';
    if (themes[activeThemeIdx] === 'light-theme') friendlyName = 'Light Mode';
    else if (themes[activeThemeIdx] === 'cozy-theme') friendlyName = 'Warm Cozy Theme';
    
    showToast(`Temă schimbată la ${friendlyName}`, 'info');
  });

  // Start Mode buttons
  document.querySelector('#mode-study button').addEventListener('click', () => startQuiz('study'));
  document.querySelector('#mode-simulation button').addEventListener('click', () => startQuiz('simulation'));
  document.getElementById('btn-start-bookmarks').addEventListener('click', () => startQuiz('bookmarks'));
  document.getElementById('btn-start-mistakes').addEventListener('click', () => startQuiz('mistakes'));

  // Active Quiz navigation and tools
  quizUI.btnPrev.addEventListener('click', prevQuestion);
  quizUI.btnNext.addEventListener('click', () => {
    if (currentIdx === currentQuiz.length - 1) {
      if (quizMode === 'simulation') {
        if (confirm('Dorești să finalizezi simularea și să trimiți răspunsurile?')) {
          finishQuiz();
        }
      }
    } else {
      nextQuestion();
    }
  });
  
  quizUI.btnSubmit.addEventListener('click', () => {
    if (confirm('Dorești să finalizezi simularea și să trimiți răspunsurile?')) {
      finishQuiz();
    }
  });

  quizUI.btnShowGrid.addEventListener('click', openNavigationModal);
  gridModal.btnClose.addEventListener('click', closeNavigationModal);
  
  // Close grid modal on overlay click
  gridModal.overlay.addEventListener('click', (e) => {
    if (e.target === gridModal.overlay) closeNavigationModal();
  });

  // Bookmark Toggle action
  quizUI.bookmarkBtn.addEventListener('click', () => {
    const question = currentQuiz[currentIdx];
    if (!question) return;

    AudioSynth.playBookmark();
    if (bookmarkedIds.has(question.number)) {
      bookmarkedIds.delete(question.number);
      showToast('Grila a fost eliminată de la favorite', 'info');
    } else {
      bookmarkedIds.add(question.number);
      showToast('Grila a fost salvată la favorite!', 'success');
    }

    saveLocalStorage();
    updateDashboardStats();
    updateLockStates();
    renderQuestion();
  });

  // Results screen events
  resultsUI.btnHome.addEventListener('click', () => {
    AudioSynth.playClick();
    changeScreen('welcome');
  });
  
  resultsUI.btnRetry.addEventListener('click', () => {
    startQuiz(quizMode);
  });
  
  resultsUI.btnRetryWrong.addEventListener('click', () => {
    const wrongQuestions = currentQuiz.filter((q, idx) => userAnswers[idx] !== q.correct_answer);
    startQuiz('mistakes', wrongQuestions);
  });

  // Review Filter Buttons
  const filterBtns = document.querySelectorAll('.filter-btn');
  filterBtns.forEach(btn => {
    btn.addEventListener('click', (e) => {
      AudioSynth.playClick();
      filterBtns.forEach(b => b.classList.remove('active'));
      const activeBtn = e.currentTarget;
      activeBtn.classList.add('active');
      
      const filter = activeBtn.dataset.filter;
      renderReviewList(filter);
    });
  });

  // Keyboard Shortcuts Support
  document.addEventListener('keydown', (e) => {
    // Skip shortcuts if user is typing (in case input fields exist in future)
    if (document.activeElement.tagName === 'INPUT' || document.activeElement.tagName === 'TEXTAREA') return;

    if (screens.quiz.classList.contains('active')) {
      if (e.key === 'ArrowLeft') {
        prevQuestion();
      } else if (e.key === 'ArrowRight' || e.key === ' ') {
        e.preventDefault(); // prevent scroll down with space
        nextQuestion();
      } else if (e.key === '1' || e.key.toLowerCase() === 'a') {
        selectAnswer(0);
      } else if (e.key === '2' || e.key.toLowerCase() === 'b') {
        selectAnswer(1);
      } else if (e.key === '3' || e.key.toLowerCase() === 'c') {
        selectAnswer(2);
      } else if (e.key.toLowerCase() === 'f' || e.key.toLowerCase() === 's') {
        quizUI.bookmarkBtn.click();
      } else if (e.key.toLowerCase() === 'm' || e.key.toLowerCase() === 'g') {
        openNavigationModal();
      }
    }
  });
}
