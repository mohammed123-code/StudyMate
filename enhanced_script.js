// StudyMate AI - Enhanced Frontend JavaScript (fixed version)
//
// Replace your existing enhanced_script.js with this file (do NOT change index.html).
// This file fixes a syntax bug and a few defensive issues so the UI features work.

class StudyMateAI {
    constructor() {
        this.uploadedFiles = [];
        this.currentQuestions = [];
        this.qaHistory = [];
        this.gameScore = 0;
        this.debateQuestions = [];
        this.quizQuestions = [];
        this.currentQuizIndex = 0;
        this.isProcessing = false;
        this.documentTopics = [];

        // API Base URL - usually your Flask dev server
        this.API_BASE = 'http://127.0.0.1:5000';

        this.initializeApp();
    }

    initializeApp() {
        try {
            this.setupEventListeners();
            this.updateStats();
            this.showWelcomeMessage();
        } catch (e) {
            console.error('Initialization error:', e);
        }
    }

    setupEventListeners() {
        // File upload
        const uploadArea = document.getElementById('uploadArea');
        const fileInput = document.getElementById('fileInput');

        if (uploadArea && fileInput) {
            uploadArea.addEventListener('click', () => fileInput.click());
            uploadArea.addEventListener('dragover', this.handleDragOver.bind(this));
            uploadArea.addEventListener('dragleave', this.handleDragLeave.bind(this));
            uploadArea.addEventListener('drop', this.handleDrop.bind(this));
            fileInput.addEventListener('change', this.handleFileSelect.bind(this));
        }

        // Buttons (some may be disabled initially)
        const bindIf = (id, fn) => {
            const el = document.getElementById(id);
            if (el) el.addEventListener('click', fn.bind(this));
        };

        bindIf('processBtn', this.processDocuments);
        bindIf('askBtn', this.askQuestion);
        bindIf('clearBtn', this.clearAll);
        bindIf('debateBtn', this.startDebateMode);
        bindIf('quizBtn', this.startQuizMode);
        bindIf('exploreBtn', this.exploreTopics);

        bindIf('downloadBtn', this.exportSession);
        bindIf('shareBtn', this.shareResults);
        bindIf('resetBtn', this.resetSession);
        bindIf('helpFab', this.showHelp);

        // Question input: Enter to ask
        const questionInput = document.getElementById('questionInput');
        if (questionInput) {
            questionInput.addEventListener('keypress', (e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    this.askQuestion();
                }
            });
        }

        // Next quiz button
        const nextQuizBtn = document.getElementById('nextQuizBtn');
        if (nextQuizBtn) {
            nextQuizBtn.addEventListener('click', this.nextQuizQuestion.bind(this));
        }
    }

    showWelcomeMessage() {
        const currentAnswer = document.getElementById('currentAnswer');
        if (!currentAnswer) return;
        currentAnswer.innerHTML = ''; // clear
        const welcomeMsg = document.createElement('div');
        welcomeMsg.className = 'answer-card animate__animated animate__fadeInUp';
        welcomeMsg.innerHTML = `
            <h3><i class="fas fa-rocket"></i> Welcome to StudyMate AI!</h3>
            <p>Upload your PDF documents to get started with intelligent learning assistance.</p>
            <div style="margin-top: 1rem; padding: 1rem; background: linear-gradient(135deg, #e3f2fd 0%, #f3e5f5 100%); border-radius: 10px;">
                <h4>🚀 What you can do:</h4>
                <ul style="margin: 0.5rem 0; padding-left: 1.5rem;">
                    <li><strong>Smart Question Generation:</strong> AI automatically creates relevant questions from your PDFs</li>
                    <li><strong>Debate Mode:</strong> Engage in challenging debates about your document topics</li>
                    <li><strong>Quiz Challenges:</strong> Test your understanding with interactive quizzes</li>
                    <li><strong>Topic Exploration:</strong> Discover key concepts and themes</li>
                    <li><strong>Contextual Answers:</strong> Get detailed answers with relevant document sections</li>
                </ul>
            </div>
        `;
        currentAnswer.appendChild(welcomeMsg);
    }

    // --- File drag & drop / selection ---
    handleDragOver(e) {
        e.preventDefault();
        e.stopPropagation();
        const el = document.getElementById('uploadArea');
        if (el) el.classList.add('drag-over');
    }

    handleDragLeave(e) {
        e.preventDefault();
        e.stopPropagation();
        const el = document.getElementById('uploadArea');
        if (el) el.classList.remove('drag-over');
    }

    handleDrop(e) {
        e.preventDefault();
        e.stopPropagation();
        const el = document.getElementById('uploadArea');
        if (el) el.classList.remove('drag-over');

        const files = Array.from(e.dataTransfer.files || []).filter(f => f.type === 'application/pdf');
        if (files.length > 0) {
            this.processFileUpload(files);
        } else {
            this.showToast('Please upload PDF files only', 'warning');
        }
    }

    handleFileSelect(e) {
        const files = Array.from(e.target.files || []);
        this.processFileUpload(files);
    }

    async processFileUpload(files) {
        if (!files || files.length === 0) return;
        const formData = new FormData();
        for (const file of files) formData.append('files', file);

        this.showLoading('Uploading and processing PDF files.');

        try {
            const response = await fetch(`${this.API_BASE}/upload`, {
                method: 'POST',
                body: formData
            });

            const result = await response.json();

            if (response.ok && result && Array.isArray(result.files)) {
                // server returns { files: [ { id, filename, size, topics } ] }
                this.uploadedFiles = result.files.map(f => ({
                    id: f.id || f.filename || Math.random().toString(36).slice(2, 9),
                    filename: f.filename || 'unknown.pdf',
                    size: f.size || (f.text ? f.text.length : 0),
                    topics: Array.isArray(f.topics) ? f.topics : []
                }));
                this.displayUploadedFiles();
                this.enableButtons();
                this.updateStats();
                this.showToast(`Successfully processed ${this.uploadedFiles.length} files!`, 'success');
            } else {
                // fallback: if server returned a single file object or different shape
                if (result && result.files && !Array.isArray(result.files)) {
                    console.warn('Server returned files in unexpected shape:', result.files);
                }
                throw new Error(result.error || 'Upload failed or returned unexpected data');
            }
        } catch (error) {
            console.error('Upload error:', error);
            this.showToast('Error uploading files: ' + (error.message || error), 'error');
        } finally {
            this.hideLoading();
        }
    }

    displayUploadedFiles() {
        const fileList = document.getElementById('fileList');
        if (!fileList) return;
        fileList.innerHTML = '';

        this.uploadedFiles.forEach(file => {
            const safeTopics = Array.isArray(file.topics) ? file.topics : [];
            const sizeK = (file.size || 0) / 1000;
            const fileItem = document.createElement('div');
            fileItem.style.cssText = `
                background: linear-gradient(135deg, #f8f9fa 0%, #e9ecef 100%);
                border: 1px solid #dee2e6;
                border-radius: 8px;
                padding: 1rem;
                margin: 0.5rem 0;
                display: flex;
                justify-content: space-between;
                align-items: center;
            `;
            fileItem.innerHTML = `
                <div>
                    <strong><i class="fas fa-file-pdf" style="color: #dc3545;"></i> ${this._escapeHtml(file.filename)}</strong>
                    <div style="font-size: 0.8rem; color: #666; margin-top: 0.2rem;">
                        Size: ${sizeK.toFixed(1)}k chars |
                        Topics: ${safeTopics.slice(0,3).map(t => this._escapeHtml(t)).join(', ')}${safeTopics.length > 3 ? '...' : ''}
                    </div>
                </div>
                <button data-fileid="${file.id}" class="remove-file-btn" style="
                    background: #dc3545; color: white; border: none;
                    border-radius: 4px; padding: 0.3rem 0.6rem; cursor: pointer;
                ">
                    <i class="fas fa-trash"></i>
                </button>
            `;
            fileList.appendChild(fileItem);
        });

        // attach remove handlers
        document.querySelectorAll('.remove-file-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const id = e.currentTarget.getAttribute('data-fileid');
                if (id) this.removeFile(id);
            });
        });

        // Update topics in right sidebar
        this.updateTopicsDisplay();
    }

    // Flatten topics, count frequency, and render
    updateTopicsDisplay() {
        const allTopics = [];
        this.uploadedFiles.forEach(file => {
            if (Array.isArray(file.topics)) {
                file.topics.forEach(t => {
                    if (typeof t === 'string' && t.trim().length > 0) {
                        allTopics.push(t.trim());
                    }
                });
            }
        });

        const topicCounts = {};
        allTopics.forEach(topic => {
            topicCounts[topic] = (topicCounts[topic] || 0) + 1;
        });

        const sortedTopics = Object.entries(topicCounts)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 10);

        const topicsSection = document.getElementById('topicsSection');
        const topicsList = document.getElementById('topicsList');

        if (!topicsSection || !topicsList) return;

        if (sortedTopics.length > 0) {
            topicsSection.style.display = 'block';
            topicsList.innerHTML = sortedTopics.map(([topic, count]) => `
                <div style="
                    background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
                    color: white;
                    padding: 0.5rem 1rem;
                    margin: 0.5rem 0;
                    border-radius: 20px;
                    font-size: 0.9rem;
                    display: flex;
                    justify-content: space-between;
                    cursor: pointer;
                ">
                    <span onclick="studyMate.exploreSpecificTopic('${this._escapeForInline(topic)}')" style="flex: 1;">${this._escapeHtml(topic)}</span>
                    <span class="badge" style="margin-left: 0.6rem;">${count}</span>
                </div>
            `).join('');
        } else {
            topicsSection.style.display = 'none';
            topicsList.innerHTML = '';
        }
    }

    // --- Buttons enabling/disabling ---
    enableButtons() {
        const buttons = ['processBtn', 'askBtn', 'debateBtn', 'quizBtn', 'exploreBtn'];
        buttons.forEach(btnId => {
            const btn = document.getElementById(btnId);
            if (btn) {
                btn.disabled = false;
                btn.style.opacity = '1';
            }
        });

        const qi = document.getElementById('questionInput');
        if (qi) qi.disabled = false;
    }

    disableButtons() {
        const buttons = ['processBtn', 'askBtn', 'debateBtn', 'quizBtn', 'exploreBtn'];
        buttons.forEach(btnId => {
            const btn = document.getElementById(btnId);
            if (btn) {
                btn.disabled = true;
                btn.style.opacity = '0.5';
            }
        });

        const qi = document.getElementById('questionInput');
        if (qi) qi.disabled = true;
    }

    // --- Process / Generate Questions ---
    async processDocuments() {
        if (this.uploadedFiles.length === 0) {
            this.showToast('Please upload documents first', 'warning');
            return;
        }

        this.showLoading('Generating intelligent questions from your documents.');

        try {
            const docIds = this.uploadedFiles.map(file => file.id);
            const response = await fetch(`${this.API_BASE}/generate_questions`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ doc_ids: docIds })
            });

            const result = await response.json();

            if (response.ok) {
                this.currentQuestions = Array.isArray(result.questions) ? result.questions : [];
                this.displayGeneratedQuestions();
                this.updateStats();
                this.showToast(`Generated ${result.total || this.currentQuestions.length} intelligent questions!`, 'success');
            } else {
                throw new Error(result.error || 'Question generation failed');
            }
        } catch (error) {
            console.error('Processing error:', error);
            this.showToast('Error generating questions: ' + (error.message || error), 'error');
        } finally {
            this.hideLoading();
        }
    }

    displayGeneratedQuestions() {
        const autoQuestions = document.getElementById('autoQuestions');
        const questionsList = document.getElementById('questionsList');
        if (!autoQuestions || !questionsList) return;

        autoQuestions.style.display = 'block';
        questionsList.innerHTML = '';

        this.currentQuestions.forEach((question, index) => {
            const questionCard = document.createElement('div');
            questionCard.className = 'question-card animate__animated animate__fadeInUp';
            questionCard.style.animationDelay = `${index * 0.1}s`;
            questionCard.innerHTML = `
                <div style="display: flex; justify-content: space-between; align-items: flex-start;">
                    <div style="flex: 1;">
                        <strong>Q${index + 1}:</strong> ${this._escapeHtml(question)}
                    </div>
                    <button class="answer-generated-btn" data-qidx="${index}" style="background: rgba(255,255,255,0.3); border: none; color: white; padding: 0.3rem 0.8rem; border-radius: 15px; cursor: pointer; margin-left: 1rem; font-size: 0.8rem;">
                        <i class="fas fa-search"></i> Answer
                    </button>
                </div>
            `;
            questionsList.appendChild(questionCard);
        });

        // attach handlers
        document.querySelectorAll('.answer-generated-btn').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                const idx = parseInt(e.currentTarget.getAttribute('data-qidx'), 10);
                if (!Number.isNaN(idx) && this.currentQuestions[idx]) {
                    await this.answerGeneratedQuestion(this.currentQuestions[idx], idx);
                }
            });
        });
    }

    async answerGeneratedQuestion(question, index) {
        await this.getAnswer(question);
        const el = document.getElementById('currentAnswer');
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    // --- Ask question flow (manual or generated) ---
    async askQuestion() {
        const questionInput = document.getElementById('questionInput');
        const question = (questionInput && questionInput.value) ? questionInput.value.trim() : '';
        if (!question) {
            this.showToast('Please type a question first', 'warning');
            return;
        }
        await this.getAnswer(question);
    }

    async getAnswer(question) {
        if (this.uploadedFiles.length === 0) {
            this.showToast('Please upload and process documents first', 'warning');
            return;
        }

        const docIds = this.uploadedFiles.map(f => f.id);
        this.showLoading('Searching documents for an answer...');

        try {
            const response = await fetch(`${this.API_BASE}/answer_question`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ question: question, doc_ids: docIds })
            });
            const result = await response.json();

            if (response.ok) {
                this.renderAnswer(result);
                this.addToHistory(question, result);
                this.updateStats();
            } else {
                throw new Error(result.error || 'Failed to get answer');
            }
        } catch (error) {
            console.error('Answer error:', error);
            this.showToast('Error fetching answer: ' + (error.message || error), 'error');
        } finally {
            this.hideLoading();
        }
    }

    renderAnswer(result) {
        const currentAnswer = document.getElementById('currentAnswer');
        if (!currentAnswer) return;
        currentAnswer.innerHTML = '';

        const confidenceColor = (result && result.confidence && result.confidence > 0.66) ? '#28a745' : (result && result.confidence > 0.4 ? '#ffc107' : '#dc3545');

        const answerCard = document.createElement('div');
        answerCard.className = 'answer-card animate__animated animate__fadeInUp';
        answerCard.innerHTML = `
            <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 1rem;">
                <h3 style="color: #667eea; margin: 0;"><i class="fas fa-lightbulb"></i> Answer</h3>
                <div style="background: ${confidenceColor}; color: white; padding: 0.3rem 0.8rem; border-radius: 15px; font-size: 0.8rem;">
                    Confidence: ${Math.round((result.confidence || 0) * 100)}%
                </div>
            </div>
            <div style="margin-bottom: 1rem;"><strong>Question:</strong> ${this._escapeHtml(result.question || '')}</div>
            <div style="background: linear-gradient(135deg, #f8f9ff 0%, #e8f2ff 100%); padding: 1.5rem; border-radius: 12px; border-left: 4px solid #667eea; margin-bottom: 1.5rem;">
                <div class="typing-effect" id="answerText">${this._escapeHtml(result.answer || '')}</div>
            </div>
        `;

        // Relevant sections
        if (result.relevant_sections && Array.isArray(result.relevant_sections) && result.relevant_sections.length) {
            const sectionsHtml = result.relevant_sections.map((section, i) => `
                <div style="background: linear-gradient(135deg, #fff9e6 0%, #f0f8ff 100%); border: 1px solid #e6f3ff; padding: 1rem; margin: 0.5rem 0; border-radius: 8px; border-left: 3px solid #667eea;">
                    <div style="font-size: 0.8rem; color: #666; margin-bottom: 0.5rem;">
                        Section ${ (section.section_id || i) + 1 } • Relevance: ${Math.round((section.relevance || 0) * 100)}%
                    </div>
                    <div style="line-height: 1.6;">${this._escapeHtml(section.text || '')}</div>
                </div>
            `).join('');
            const relSection = document.createElement('div');
            relSection.innerHTML = `<h4 style="color: #764ba2; margin-bottom: 1rem;"><i class="fas fa-file-text"></i> Relevant Document Sections</h4>${sectionsHtml}`;
            answerCard.appendChild(relSection);
        }

        // Related actions
        const actions = document.createElement('div');
        actions.style = 'margin-top: 1.5rem; display: flex; gap: 1rem;';
        const askRelBtn = document.createElement('button');
        askRelBtn.className = 'btn btn-primary';
        askRelBtn.style.flex = '1';
        askRelBtn.innerHTML = `<i class="fas fa-plus"></i> Ask Related Question`;
        askRelBtn.onclick = () => this.askRelatedQuestion(result.question, result.answer);

        const debateBtn = document.createElement('button');
        debateBtn.className = 'btn btn-game';
        debateBtn.style.flex = '1';
        debateBtn.innerHTML = `<i class="fas fa-comments"></i> Debate This Topic`;
        debateBtn.onclick = () => { this.startDebateAbout(result.question); };

        actions.appendChild(askRelBtn);
        actions.appendChild(debateBtn);
        answerCard.appendChild(actions);

        currentAnswer.appendChild(answerCard);

        // Make sure history section is visible
        const historySection = document.getElementById('historySection');
        if (historySection) historySection.style.display = 'block';
    }

    // --- Debate / Quiz / Explore flows ---
    async startDebateMode() {
        if (this.uploadedFiles.length === 0) {
            this.showToast('Please upload documents first', 'warning');
            return;
        }
        this.showLoading('Setting up debate arena.');
        try {
            const docIds = this.uploadedFiles.map(f => f.id);
            const r = await fetch(`${this.API_BASE}/start_debate`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ doc_ids: docIds })
            });
            const result = await r.json();
            if (r.ok) {
                this.debateQuestions = Array.isArray(result.questions) ? result.questions : [];
                this.displayDebateMode(result.topic || 'Debate Topic');
                this.showToast('Debate arena is ready!', 'success');
            } else {
                throw new Error(result.error || 'Failed to start debate');
            }
        } catch (e) {
            console.error('Debate error:', e);
            this.showToast('Error starting debate: ' + (e.message || e), 'error');
        } finally {
            this.hideLoading();
        }
    }

    displayDebateMode(topic) {
        const gameMode = document.getElementById('gameMode');
        const gameContent = document.getElementById('gameContent');
        if (!gameMode || !gameContent) return;

        gameMode.style.display = 'block';
        gameContent.innerHTML = `
            <div style="text-align: center; margin-bottom: 2rem;">
                <h3>🏛️ Debate Topic: "${this._escapeHtml(topic)}"</h3>
                <p>Choose a question to start your debate challenge!</p>
            </div>
            <div id="debateQuestionsList">
                ${this.debateQuestions.map((q, i) => `
                    <div class="question-suggestion" data-idx="${i}" style="padding: .6rem .8rem; margin: .4rem 0; background: rgba(255,255,255,0.08); border-radius: 8px; cursor:pointer;">
                        <strong>Round ${i + 1}:</strong> ${this._escapeHtml(q)}
                        <i class="fas fa-arrow-right" style="float: right; margin-top: 0.2rem;"></i>
                    </div>
                `).join('')}
            </div>
        `;

        // attach click handlers
        document.querySelectorAll('#debateQuestionsList .question-suggestion').forEach(el => {
            el.addEventListener('click', (e) => {
                const idx = parseInt(el.getAttribute('data-idx'), 10);
                if (!Number.isNaN(idx)) this.startDebateQuestion(idx);
            });
        });

        gameMode.scrollIntoView({ behavior: 'smooth' });
    }

    startDebateQuestion(questionIndex) {
        const question = this.debateQuestions[questionIndex];
        const gameContent = document.getElementById('gameContent');
        if (!gameContent) return;
        gameContent.innerHTML = `
            <div style="text-align: center; margin-bottom: 2rem;">
                <h3>🎯 Debate Round ${questionIndex + 1}</h3>
                <div style="background: rgba(255,255,255,0.2); padding: 1rem; border-radius: 10px; margin: 1rem 0;">
                    <strong>${this._escapeHtml(question)}</strong>
                </div>
            </div>
            <div style="margin-bottom: 2rem;">
                <textarea id="debateAnswer" placeholder="Present your argument here. Support your position with evidence from the documents." 
                         style="width: 100%; height: 150px; padding: 1rem; border-radius: 10px; resize: vertical;"></textarea>
            </div>
            <div style="display: flex; gap: 1rem;">
                <button id="submitDebateBtn" class="btn btn-success" style="flex: 1;">
                    <i class="fas fa-paper-plane"></i> Submit Argument
                </button>
                <button id="skipDebateBtn" class="btn btn-danger" style="flex: 1;">
                    <i class="fas fa-skip-forward"></i> Skip Round
                </button>
            </div>
            <div class="score-display" style="margin-top: 1rem;">Debate Score: ${this.gameScore}</div>
        `;

        document.getElementById('submitDebateBtn').addEventListener('click', () => this.submitDebateAnswer(questionIndex));
        document.getElementById('skipDebateBtn').addEventListener('click', () => this.skipDebateQuestion(questionIndex));
    }

    submitDebateAnswer(questionIndex) {
        const answerEl = document.getElementById('debateAnswer');
        const answer = answerEl ? answerEl.value.trim() : '';
        if (!answer) {
            this.showToast('Please provide your argument', 'warning');
            return;
        }

        let points = 0;
        if (answer.length > 100) points += 2;
        if (answer.length > 250) points += 3;
        if (answer.toLowerCase().includes('because') || answer.toLowerCase().includes('evidence')) points += 2;
        if (answer.toLowerCase().includes('however') || answer.toLowerCase().includes('although')) points += 2;

        this.gameScore += points;
        this.updateStats();
        this.showToast(`Great argument! You earned ${points} points!`, 'success');

        if (questionIndex + 1 < this.debateQuestions.length) {
            setTimeout(() => this.startDebateQuestion(questionIndex + 1), 1000);
        } else {
            setTimeout(() => this.endDebateGame(), 1000);
        }
    }

    skipDebateQuestion(questionIndex) {
        if (questionIndex + 1 < this.debateQuestions.length) {
            this.startDebateQuestion(questionIndex + 1);
        } else {
            this.endDebateGame();
        }
    }

    endDebateGame() {
        const gameContent = document.getElementById('gameContent');
        if (!gameContent) return;
        gameContent.innerHTML = `
            <div style="text-align: center;">
                <h3>🏁 Debate Completed</h3>
                <p>Your final debate score: <strong>${this.gameScore}</strong></p>
                <button id="returnHomeBtn" class="btn btn-primary" style="margin-top: 1rem;">Return</button>
            </div>
        `;
        document.getElementById('returnHomeBtn').addEventListener('click', () => {
            document.getElementById('gameMode').style.display = 'none';
            this.showWelcomeMessage();
        });
    }

    async startQuizMode() {
        if (this.uploadedFiles.length === 0) {
            this.showToast('Please upload documents first', 'warning');
            return;
        }

        this.showLoading('Preparing quiz...');

        try {
            const docIds = this.uploadedFiles.map(f => f.id);
            const response = await fetch(`${this.API_BASE}/start_quiz`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ doc_ids: docIds })
            });

            const result = await response.json();
            if (response.ok) {
                this.quizQuestions = Array.isArray(result.questions) ? result.questions : [];
                this.currentQuizIndex = 0;
                this.showQuizQuestion();
                this.showToast('Quiz ready!', 'success');
            } else {
                throw new Error(result.error || 'Quiz start failed');
            }
        } catch (e) {
            console.error('Quiz error:', e);
            this.showToast('Error starting quiz: ' + (e.message || e), 'error');
        } finally {
            this.hideLoading();
        }
    }

    showQuizQuestion() {
        const quizMode = document.getElementById('quizMode');
        const quizQuestion = document.getElementById('quizQuestion');
        const quizOptions = document.getElementById('quizOptions');
        if (!quizMode || !quizQuestion || !quizOptions) return;

        if (!this.quizQuestions || this.quizQuestions.length === 0) {
            this.showToast('No quiz questions available', 'warning');
            return;
        }

        quizMode.style.display = 'block';
        const q = this.quizQuestions[this.currentQuizIndex];
        quizQuestion.innerHTML = `<div class="quiz-question">${this._escapeHtml(q.question || 'Question')}</div>`;

        quizOptions.innerHTML = '';
        (q.options || []).forEach((opt, idx) => {
            const optBtn = document.createElement('div');
            optBtn.className = 'quiz-option';
            optBtn.textContent = opt;
            optBtn.addEventListener('click', () => {
                // mark selected and show correct/incorrect
                const correctIndex = q.correct;
                document.querySelectorAll('.quiz-option').forEach((el) => el.classList.remove('selected','correct','incorrect'));
                optBtn.classList.add('selected');
                if (idx === correctIndex) {
                    optBtn.classList.add('correct');
                    this.gameScore += 2;
                    this.showToast('Correct!', 'success');
                } else {
                    optBtn.classList.add('incorrect');
                    this.showToast('Incorrect.', 'error');
                }
                this.updateStats();
            });
            quizOptions.appendChild(optBtn);
        });

        document.getElementById('quizScore').textContent = `Questions Answered: ${this.currentQuizIndex + 1}/${this.quizQuestions.length}`;
    }

    nextQuizQuestion() {
        if (this.currentQuizIndex + 1 < this.quizQuestions.length) {
            this.currentQuizIndex++;
            this.showQuizQuestion();
        } else {
            this.showToast('Quiz completed!', 'success');
            document.getElementById('quizMode').style.display = 'none';
        }
    }

    // --- Topics exploration helpers ---
    async exploreTopics() {
        if (this.uploadedFiles.length === 0) {
            this.showToast('Please upload documents first', 'warning');
            return;
        }
        // get document summary/topics from server if endpoint exists
        try {
            const docIds = this.uploadedFiles.map(f => f.id);
            const r = await fetch(`${this.API_BASE}/get_document_summary`, {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ doc_ids: docIds })
            });
            const res = await r.json();
            if (r.ok) {
                this.displayTopicsExploration(res);
            } else {
                throw new Error(res.error || 'Topic exploration failed');
            }
        } catch (e) {
            console.error('Explore error:', e);
            this.showToast('Topic exploration failed: ' + (e.message || e), 'error');
        }
    }

    displayTopicsExploration(result) {
        const currentAnswer = document.getElementById('currentAnswer');
        if (!currentAnswer) return;

        const explorationCard = document.createElement('div');
        explorationCard.className = 'answer-card animate__animated animate__fadeInUp';
        explorationCard.innerHTML = `
            <h3 style="color: #667eea;"><i class="fas fa-tags"></i> Key Topics Discovered</h3>
            <div style="display: grid; gap: 0.5rem; margin-top: 1rem;">
                ${(result.topics || []).map(topic => `
                    <span onclick="studyMate.exploreSpecificTopic('${this._escapeForInline(topic)}')" style="display:inline-block; padding:.5rem 1rem; border-radius:20px; cursor:pointer; color:white; background:linear-gradient(135deg,#667eea,#764ba2);">
                        ${this._escapeHtml(topic)}
                    </span>
                `).join('')}
            </div>
            <div style="margin-top: 1rem; display:flex; gap: .5rem;">
                <button class="btn btn-primary" id="generateTopicQuestionsBtn"><i class="fas fa-lightbulb"></i> Generate Topic Questions</button>
                <button class="btn btn-game" id="startTopicDebateBtn"><i class="fas fa-comments"></i> Debate Key Topics</button>
                <button class="btn btn-success" id="createTopicQuizBtn"><i class="fas fa-graduation-cap"></i> Topic-Based Quiz</button>
            </div>
        `;
        currentAnswer.appendChild(explorationCard);

        // bind the topic buttons
        const genBtn = document.getElementById('generateTopicQuestionsBtn');
        if (genBtn) genBtn.addEventListener('click', () => this.generateTopicQuestions());
        const tdeb = document.getElementById('startTopicDebateBtn');
        if (tdeb) tdeb.addEventListener('click', () => this.startTopicDebate());
        const tquiz = document.getElementById('createTopicQuizBtn');
        if (tquiz) tquiz.addEventListener('click', () => this.createTopicQuiz());
    }

    async exploreSpecificTopic(topic) {
        if (!topic) return;
        const question = `Tell me more about ${topic} and its significance in the document.`;
        await this.getAnswer(question);
    }

    async generateTopicQuestions() {
        await this.processDocuments();
        this.showToast('Generated questions focusing on key topics!', 'success');
    }

    async startTopicDebate() {
        await this.startDebateMode();
    }

    async createTopicQuiz() {
        await this.startQuizMode();
    }

    // --- Session / Export / Share ---
    async exportSession() {
        try {
            const docIds = this.uploadedFiles.map(f => f.id);
            const response = await fetch(`${this.API_BASE}/export_session`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ doc_ids: docIds, qa_history: this.qaHistory })
            });
            const result = await response.json();
            if (response.ok) {
                const dataStr = JSON.stringify(result, null, 2);
                const dataBlob = new Blob([dataStr], { type: 'application/json' });
                const link = document.createElement('a');
                link.href = URL.createObjectURL(dataBlob);
                link.download = `studymate_session_${new Date().toISOString().split('T')[0]}.json`;
                link.click();
                this.showToast('Session exported successfully!', 'success');
            } else {
                throw new Error(result.error || 'Export failed');
            }
        } catch (e) {
            console.error('Export error:', e);
            this.showToast('Error exporting session: ' + (e.message || e), 'error');
        }
    }

    shareResults() {
        if (navigator.share) {
            navigator.share({
                title: 'StudyMate AI Results',
                text: `I've been studying with StudyMate AI! Processed ${this.uploadedFiles.length} documents, answered ${this.qaHistory.length} questions, and scored ${this.gameScore} points in learning games!`,
                url: window.location.href
            });
        } else {
            const shareText = `I've been studying with StudyMate AI! Processed ${this.uploadedFiles.length} documents, answered ${this.qaHistory.length} questions, and scored ${this.gameScore} points in learning games! Check it out: ${window.location.href}`;
            navigator.clipboard.writeText(shareText).then(() => {
                this.showToast('Share text copied to clipboard!', 'success');
            }).catch(() => {
                this.showToast('Unable to share. Try the export feature instead.', 'warning');
            });
        }
    }

    resetSession() {
        if (!confirm('Are you sure you want to start a new session? This will clear all uploaded documents and history.')) return;
        this.uploadedFiles = [];
        this.currentQuestions = [];
        this.qaHistory = [];
        this.gameScore = 0;
        this.debateQuestions = [];
        this.quizQuestions = [];
        this.currentQuizIndex = 0;

        ['fileList','currentAnswer','qaHistory'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.innerHTML = '';
        });

        const autoQ = document.getElementById('autoQuestions'); if (autoQ) autoQ.style.display = 'none';
        const gameMode = document.getElementById('gameMode'); if (gameMode) gameMode.style.display = 'none';
        const quizMode = document.getElementById('quizMode'); if (quizMode) quizMode.style.display = 'none';
        const historySection = document.getElementById('historySection'); if (historySection) historySection.style.display = 'none';
        const topicsSection = document.getElementById('topicsSection'); if (topicsSection) topicsSection.style.display = 'none';

        this.disableButtons();
        this.updateStats();
        this.showWelcomeMessage();
        this.showToast('New session started!', 'success');
    }

    clearAll() {
        if (!confirm('Clear the current answer area and question input?')) return;
        const currentAnswer = document.getElementById('currentAnswer'); if (currentAnswer) currentAnswer.innerHTML = '';
        const questionInput = document.getElementById('questionInput'); if (questionInput) questionInput.value = '';
        this.showWelcomeMessage();
        this.showToast('Workspace cleared!', 'success');
    }

    showHelp() {
        const helpContent = `
            <div style="max-width: 600px;">
                <h3><i class="fas fa-question-circle"></i> StudyMate AI Help</h3>
                <div style="margin: 1.5rem 0;">
                    <h4>🚀 Getting Started</h4>
                    <ol style="padding-left: 1.5rem; line-height: 1.8;">
                        <li>Upload PDF documents using drag & drop or click to browse</li>
                        <li>Click "Process & Generate Questions" to analyze your documents</li>
                        <li>Use the generated questions or ask your own</li>
                        <li>Try different learning modes for interactive experiences</li>
                    </ol>
                </div>
            </div>
        `;
        this.showModal('StudyMate AI Help', helpContent);
    }

    // --- Utility / UI helpers ---
    showLoading(message = 'Processing.') {
        const loading = document.getElementById('loading');
        const loadingText = document.getElementById('loadingText');
        if (loading) loading.style.display = 'block';
        if (loadingText) loadingText.textContent = message;
        this.isProcessing = true;
        document.querySelectorAll('button').forEach(btn => {
            if (!btn.classList.contains('fab')) {
                btn.style.opacity = '0.6';
                btn.style.pointerEvents = 'none';
            }
        });
    }

    hideLoading() {
        const loading = document.getElementById('loading');
        if (loading) loading.style.display = 'none';
        this.isProcessing = false;
        document.querySelectorAll('button').forEach(btn => {
            btn.style.opacity = '1';
            btn.style.pointerEvents = 'auto';
        });
    }

    showToast(message, type = 'success') {
        const toast = document.getElementById('toast');
        if (!toast) {
            alert(message);
            return;
        }
        toast.textContent = message;
        toast.className = `toast ${type} show`;
        setTimeout(() => toast.classList.remove('show'), 4000);
    }

    showModal(title, content) {
        const overlay = document.createElement('div');
        overlay.style.cssText = `position: fixed; top:0; left:0; width:100%; height:100%; background: rgba(0,0,0,0.8); display:flex; justify-content:center; align-items:center; z-index:10000;`;
        overlay.className = 'overlay';
        const modal = document.createElement('div');
        modal.style.cssText = `background:white; border-radius:12px; padding:1.5rem; max-width:90%; max-height:80%; overflow:auto; position:relative;`;
        modal.innerHTML = `<button style="position:absolute; top:.5rem; right:.6rem; background:none; border:none; font-size:1.5rem; cursor:pointer;">&times;</button><h2 style="margin-top:0; color:#667eea;">${this._escapeHtml(title)}</h2>${content}`;
        overlay.appendChild(modal);
        document.body.appendChild(overlay);
        modal.querySelector('button').addEventListener('click', () => overlay.remove());
        overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
    }

    addToHistory(question, result) {
        this.qaHistory.unshift({
            question: question,
            answer: result.answer || '',
            confidence: result.confidence || 0,
            timestamp: new Date().toLocaleString(),
            relevant_sections: result.relevant_sections || []
        });
        if (this.qaHistory.length > 10) this.qaHistory = this.qaHistory.slice(0, 10);
        this.updateHistoryDisplay();
    }

    updateHistoryDisplay() {
        const historySection = document.getElementById('qaHistory');
        if (!historySection) return;
        historySection.innerHTML = '';
        this.qaHistory.forEach((item, index) => {
            const historyItem = document.createElement('div');
            historyItem.style.cssText = `background: linear-gradient(135deg, #f8f9fa 0%, #e9ecef 100%); border: 1px solid #dee2e6; border-radius:12px; padding:1rem; margin:.5rem 0; cursor:pointer;`;
            historyItem.innerHTML = `
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:.5rem;">
                    <strong style="color:#667eea;">Q: ${this._escapeHtml(item.question)}</strong>
                    <small style="color:#666;">${this._escapeHtml(item.timestamp)}</small>
                </div>
                <div style="color:#555; font-size:.9rem; display:none;" id="answer-${index}">
                    <strong>A:</strong> ${this._escapeHtml(item.answer.substring(0,200))}${item.answer.length > 200 ? '...' : ''}
                </div>
            `;
            historyItem.addEventListener('click', () => {
                const answerDiv = historyItem.querySelector(`#answer-${index}`);
                if (answerDiv) answerDiv.style.display = answerDiv.style.display === 'none' ? 'block' : 'none';
            });
            historySection.appendChild(historyItem);
        });
    }

    updateStats() {
        const fileCount = document.getElementById('fileCount');
        const questionCount = document.getElementById('questionCount');
        const gameScore = document.getElementById('gameScore');
        const learningProgress = document.getElementById('learningProgress');
        if (fileCount) fileCount.textContent = this.uploadedFiles.length;
        if (questionCount) questionCount.textContent = (this.currentQuestions.length + this.qaHistory.length);
        if (gameScore) gameScore.textContent = this.gameScore;
        if (learningProgress) {
            const totalActivity = this.uploadedFiles.length + this.qaHistory.length + (this.gameScore / 10);
            const progress = Math.min(Math.round(totalActivity * 5), 100);
            learningProgress.textContent = progress + '%';
        }
    }

    askRelatedQuestion(originalQuestion, originalAnswer) {
        const relatedQuestions = [
            `Can you elaborate more on: ${originalQuestion}?`,
            `What are the implications of this answer?`,
            `How does this relate to other concepts in the document?`,
            `What examples support this information?`,
            `Are there any counterarguments to consider?`
        ];
        const randomQuestion = relatedQuestions[Math.floor(Math.random() * relatedQuestions.length)];
        const qi = document.getElementById('questionInput');
        if (qi) qi.value = randomQuestion;
        this.showToast('Related question suggested! Click "Get Answer" to explore.', 'success');
    }

    startDebateAbout(topic) {
        this.showToast('Starting debate about this topic.', 'success');
        setTimeout(() => this.startDebateMode(), 700);
    }

    removeFile(fileId) {
        this.uploadedFiles = this.uploadedFiles.filter(f => f.id !== fileId);
        this.displayUploadedFiles();
        this.updateStats();
        if (this.uploadedFiles.length === 0) {
            this.disableButtons();
            const topicsSection = document.getElementById('topicsSection');
            if (topicsSection) topicsSection.style.display = 'none';
        }
        this.showToast('File removed successfully', 'success');
    }

    // --- small helpers ---
    _escapeHtml(str) {
        if (!str && str !== 0) return '';
        return String(str).replace(/[&<>"']/g, (m) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
    }
    // for putting into single-quoted inline onclick handlers
    _escapeForInline(str) {
        if (!str && str !== 0) return '';
        return String(str).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/"/g,'&quot;');
    }
}

// Initialize when DOM ready
document.addEventListener('DOMContentLoaded', () => {
    window.studyMate = new StudyMateAI();
    document.querySelectorAll('.animate__animated').forEach((el, i) => el.style.animationDelay = `${i * 0.1}s`);
    console.log('StudyMate AI initialized successfully! 🚀');
});
