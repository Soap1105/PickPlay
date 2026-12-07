/**
 * PickPlay 통합 사운드 관리자 (SoundManager)
 * - BGM(배경음) 및 SFX(효과음) 분리 제어
 * - localStorage 볼륨/음소거 설정 영구 저장
 * - 브라우저 Autoplay 언락 지원
 */
(function() {
    // 기본 볼륨 설정값
    const DEFAULT_BGM_VOL = 0.07; // 은은한 BGM (7%)
    const DEFAULT_SFX_VOL = 0.50; // 명확한 효과음 (50%)

    // 오디오 리소스 매핑
    const BGM_SOURCES = {
        bingo: '/BGM/BingoBgm.mp3',
        liar: '/BGM/LiarBgm.wav',
        bomb: '/BGM/BombBgm.wav'
    };

    const SFX_SOURCES = {
        call: '/call.mp3',
        bingoChalk: '/sounds/bingo_chalk.wav',
        event: '/event.wav',
        gameStart: '/event.wav',
        buttonClick: '/sounds/card_place1.ogg',
        stamp: '/sounds/card_place.mp3',
        cardDeal: '/sounds/card_deal.ogg',
        cardFlip: '/sounds/card_flip.mp3',
        superBombSiren: '/sounds/super_bomb_siren.mp3',
        bombExplosion: '/sounds/bomb_explosion.mp3',
        bombWordSuccess: '/sounds/bomb_word_success.wav',
        bombWordReject: '/sounds/bomb_word_reject.wav',
        bombRouletteTick: '/sounds/bomb_roulette_tick.wav',
        bombLockon: '/sounds/bomb_lockon.wav',
        bombLaunch: '/sounds/bomb_launch.wav',
        bombLand: '/sounds/bomb_land.wav'
    };

    class SoundManager {
        constructor() {
            // 로컬 스토리지에서 이전 설정 불러오기
            this.bgmVolume = this._loadFloat('pp_bgm_vol', DEFAULT_BGM_VOL);
            this.sfxVolume = this._loadFloat('pp_sfx_vol', DEFAULT_SFX_VOL);
            this.isMuted = localStorage.getItem('pp_sound_muted') === 'true';

            // 오디오 객체 풀
            this.currentBgm = null;
            this.currentBgmName = null;
            this.pendingBgm = null; // 브라우저 자동재생 차단 시 대기할 BGM
            this.sfxPool = {};
            this._unlockHandler = null;

            // 사전 로드
            this._initAudio();

            // 유저 첫 인터랙션 시 자동재생 언락 안전장치 등록
            this._armAutoplayUnlock();
        }

        _loadFloat(key, defaultVal) {
            const val = localStorage.getItem(key);
            if (val === null || isNaN(val)) return defaultVal;
            return Math.max(0, Math.min(1, parseFloat(val)));
        }

        _initAudio() {
            // SFX 객체 생성 (초기 진입 시 HTTP/1.1 연결 슬롯 독점을 방지하기 위해 metadata 프리로드 적용)
            for (const [key, src] of Object.entries(SFX_SOURCES)) {
                try {
                    const audio = new Audio(src);
                    audio.preload = 'metadata';
                    this.sfxPool[key] = audio;
                } catch(e) {
                    console.warn(`[SoundManager] SFX '${key}' 생성 실패:`, e);
                }
            }
        }

        // 브라우저 Autoplay 차단 시 유저의 첫 클릭/키입력을 감지해 BGM을 즉시 깨우는 리스너
        _armAutoplayUnlock() {
            if (this._unlockHandler) return;

            this._unlockHandler = () => {
                this._disarmAutoplayUnlock();

                // 1) 이미 생성된 currentBgm이 일시정지 상태라면 재생 시도
                if (this.currentBgm && this.currentBgm.paused && !this.isMuted) {
                    this.currentBgm.play()
                        .then(() => {
                            this.pendingBgm = null;
                            console.log(`[SoundManager] 인터랙션 감지: BGM '${this.currentBgmName}' 언락 재생 성공`);
                        })
                        .catch(() => {});
                } else if (this.pendingBgm && !this.isMuted) {
                    // 2) 대기 중이던 pendingBgm이 있다면 재생
                    const target = this.pendingBgm;
                    this.pendingBgm = null;
                    this.playBgm(target);
                }
            };

            ['click', 'keydown', 'pointerdown', 'touchstart'].forEach(evt => {
                window.addEventListener(evt, this._unlockHandler, { capture: true, once: true });
            });
        }

        _disarmAutoplayUnlock() {
            if (this._unlockHandler) {
                ['click', 'keydown', 'pointerdown', 'touchstart'].forEach(evt => {
                    window.removeEventListener(evt, this._unlockHandler, { capture: true });
                });
                this._unlockHandler = null;
            }
        }

        _clearBgmFade() {
            if (this._bgmFadeTimer) {
                clearInterval(this._bgmFadeTimer);
                this._bgmFadeTimer = null;
            }
        }

        _fadeAudioVolume(audio, fromVol, toVol, fadeMs, onDone = null) {
            this._clearBgmFade();
            if (!audio || fadeMs <= 0 || this.isMuted) {
                if (audio) audio.volume = this.isMuted ? 0 : toVol;
                if (onDone) onDone();
                return;
            }
            const stepMs = 30;
            const steps = Math.max(1, Math.round(fadeMs / stepMs));
            let cur = 0;
            audio.volume = Math.max(0, Math.min(1, fromVol));
            this._bgmFadeTimer = setInterval(() => {
                cur++;
                const t = Math.min(1, cur / steps);
                const eased = (toVol >= fromVol) ? Math.pow(t, 1.2) : (1 - Math.pow(1 - t, 2));
                try {
                    audio.volume = Math.max(0, Math.min(1, fromVol + (toVol - fromVol) * eased));
                } catch (e) {}
                if (cur >= steps) {
                    this._clearBgmFade();
                    if (onDone) onDone();
                }
            }, stepMs);
        }

        // BGM 재생 (fadeMs > 0이면 부드럽게 페이드 인)
        playBgm(name, fadeMs = 0) {
            const src = BGM_SOURCES[name];
            if (!src) return;

            // 이미 동일한 BGM이 정상 재생 중인 경우 리턴
            if (this.currentBgm && this.currentBgmName === name && !this.currentBgm.paused) {
                this.pendingBgm = null;
                return;
            }

            // 만약 동일한 BGM 객체가 이미 생성되어 있지만 paused 상태인 경우 재생만 시도
            if (this.currentBgm && this.currentBgmName === name) {
                this.pendingBgm = name;
                const targetVol = this.isMuted ? 0 : this.bgmVolume;
                this.currentBgm.volume = (fadeMs > 0) ? 0 : targetVol;
                this.currentBgm.play()
                    .then(() => {
                        this.pendingBgm = null;
                        this._disarmAutoplayUnlock();
                        if (fadeMs > 0 && this.currentBgm) {
                            this._fadeAudioVolume(this.currentBgm, 0, this.bgmVolume, fadeMs);
                        }
                        console.log(`[SoundManager] BGM '${name}' 재개`);
                    })
                    .catch((err) => {
                        console.warn(`[SoundManager] BGM 재생 대기 (인터랙션 대기):`, err);
                        this._armAutoplayUnlock();
                    });
                return;
            }

            this.stopBgm();

            try {
                const bgmAudio = new Audio(src);
                bgmAudio.loop = true;
                const targetVol = this.isMuted ? 0 : this.bgmVolume;
                bgmAudio.volume = (fadeMs > 0) ? 0 : targetVol;
                this.currentBgm = bgmAudio;
                this.currentBgmName = name;
                this.pendingBgm = name;

                bgmAudio.play()
                    .then(() => {
                        if (this.currentBgm !== bgmAudio) return;
                        this.pendingBgm = null;
                        this._disarmAutoplayUnlock();
                        if (fadeMs > 0) {
                            this._fadeAudioVolume(bgmAudio, 0, this.bgmVolume, fadeMs);
                        }
                        console.log(`[SoundManager] BGM '${name}' 재생 시작`);
                    })
                    .catch((err) => {
                        console.warn(`[SoundManager] BGM 재생 대기 (인터랙션 대기):`, err);
                        this._armAutoplayUnlock();
                    });
            } catch(e) {
                console.warn(`[SoundManager] BGM '${name}' 생성 실패:`, e);
            }
        }

        // BGM 정지 (fadeMs > 0이면 부드럽게 페이드 아웃 후 정지)
        stopBgm(fadeMs = 0) {
            this.pendingBgm = null;
            this._disarmAutoplayUnlock();
            this._clearBgmFade();
            if (this.currentBgm) {
                const fadingAudio = this.currentBgm;
                this.currentBgm = null;
                this.currentBgmName = null;
                if (fadeMs > 0 && !fadingAudio.paused && !this.isMuted && fadingAudio.volume > 0) {
                    const startVol = fadingAudio.volume;
                    const stepMs = 30;
                    const steps = Math.max(1, Math.round(fadeMs / stepMs));
                    let cur = 0;
                    const outTimer = setInterval(() => {
                        cur++;
                        const t = Math.min(1, cur / steps);
                        const remain = Math.pow(1 - t, 2);
                        try {
                            fadingAudio.volume = Math.max(0, startVol * remain);
                        } catch (e) {}
                        if (cur >= steps) {
                            clearInterval(outTimer);
                            fadingAudio.pause();
                            fadingAudio.currentTime = 0;
                        }
                    }, stepMs);
                } else {
                    fadingAudio.pause();
                    fadingAudio.currentTime = 0;
                }
            }
        }

        // SFX 재생 (연타 시 소리가 씹히지 않도록 인스턴스 복제 지원)
        playSfx(name) {
            if (this.isMuted) return;
            const originalAudio = this.sfxPool[name];
            if (!originalAudio) return;

            try {
                // 이미 재생 중이면 cloneNode로 독립 오디오를 생성하여 매끄럽게 겹쳐서 출력
                const audio = originalAudio.paused ? originalAudio : originalAudio.cloneNode();
                audio.currentTime = 0;
                audio.volume = this.sfxVolume;
                audio.play().catch(() => {});
            } catch (e) {
                // cloneNode 실패 시 기존 단일 인스턴스 재생으로 폴백
                originalAudio.currentTime = 0;
                originalAudio.volume = this.sfxVolume;
                originalAudio.play().catch(() => {});
            }
        }

        // play() 범용 단축 헬퍼 (playSfx 별칭)
        play(name) {
            return this.playSfx(name);
        }

        // 라이어 진술 제출 시 굵은 연필 필기음 (Web Audio API 0.62s 5획 사각거림)
        playLiarWrite() {
            if (this.isMuted || this.sfxVolume <= 0) return;
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (!AudioCtx) return;

            try {
                if (!this._writeCtx) {
                    this._writeCtx = new AudioCtx();
                }
                const ac = this._writeCtx;
                if (ac.state === 'suspended') ac.resume().catch(() => {});

                const t = ac.currentTime;
                const volScale = Math.max(0.15, Math.min(1.5, this.sfxVolume * 1.1));

                const playNibStroke = (start, dur, fStart, fEnd, q, amp) => {
                    const len = Math.max(1, Math.floor(ac.sampleRate * dur));
                    const buf = ac.createBuffer(1, len, ac.sampleRate);
                    const data = buf.getChannelData(0);
                    let prev = 0;
                    for (let i = 0; i < len; i++) {
                        const w = Math.random() * 2 - 1;
                        data[i] = (w - prev * 0.55) * 0.65;
                        prev = w;
                    }

                    const src = ac.createBufferSource();
                    src.buffer = buf;

                    const hp = ac.createBiquadFilter();
                    hp.type = 'highpass';
                    hp.frequency.setValueAtTime(1050, start);

                    const bp = ac.createBiquadFilter();
                    bp.type = 'bandpass';
                    bp.Q.setValueAtTime(q, start);
                    bp.frequency.setValueAtTime(fStart, start);
                    bp.frequency.linearRampToValueAtTime(fEnd, start + dur);

                    const g = ac.createGain();
                    const peak = amp * volScale;
                    g.gain.setValueAtTime(0.0001, start);
                    g.gain.exponentialRampToValueAtTime(peak, start + Math.min(0.018, dur * 0.25));
                    g.gain.setValueAtTime(peak * 0.88, start + dur * 0.68);
                    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);

                    src.connect(hp);
                    hp.connect(bp);
                    bp.connect(g);
                    g.connect(ac.destination);

                    src.start(start);
                    src.stop(start + dur);
                };

                playNibStroke(t + 0.00, 0.090, 1900, 2450, 2.7, 0.36);
                playNibStroke(t + 0.10, 0.120, 2300, 1800, 2.8, 0.42);
                playNibStroke(t + 0.23, 0.080, 2000, 2550, 2.6, 0.34);
                playNibStroke(t + 0.32, 0.110, 2200, 1850, 2.7, 0.40);
                playNibStroke(t + 0.44, 0.175, 1850, 2500, 2.5, 0.44);
            } catch (e) {}
        }

        // 빙고 수업 시작/종료 학교 종소리 (Web Audio API 0.85x 웨스트민스터 차임벨)
        playBingoSchoolBell() {
            if (this.isMuted || this.sfxVolume <= 0) return;
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (!AudioCtx) return;

            try {
                if (!this._bellCtx) {
                    const ctx = new AudioCtx();
                    const sr = ctx.sampleRate;
                    const len = Math.floor(sr * 1.4);
                    const imp = ctx.createBuffer(2, len, sr);
                    for (let ch = 0; ch < 2; ch++) {
                        const d = imp.getChannelData(ch);
                        for (let i = 0; i < len; i++) {
                            d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.8);
                        }
                    }
                    const reverb = ctx.createConvolver();
                    reverb.buffer = imp;
                    const dry = ctx.createGain();
                    const wet = ctx.createGain();
                    dry.gain.value = 0.72;
                    wet.gain.value = 0.44;
                    dry.connect(ctx.destination);
                    reverb.connect(wet);
                    wet.connect(ctx.destination);
                    this._bellCtx = ctx;
                    this._bellDry = dry;
                    this._bellWet = reverb;
                }

                const ctx = this._bellCtx;
                if (ctx.state === 'suspended') {
                    ctx.resume().catch(() => {});
                }
                const dry = this._bellDry;
                const reverb = this._bellWet;
                const now = ctx.currentTime + 0.03;
                const s = 0.85;
                const v = Math.min(1, Math.max(0.05, this.sfxVolume * 1.4));

                const playTubular = (freq, startTime, duration, gainPeak) => {
                    const filter = ctx.createBiquadFilter();
                    filter.type = 'lowpass';
                    filter.frequency.setValueAtTime(3600, startTime);
                    filter.frequency.exponentialRampToValueAtTime(1100, startTime + duration);

                    const master = ctx.createGain();
                    master.gain.setValueAtTime(0.0001, startTime);
                    master.gain.linearRampToValueAtTime(gainPeak, startTime + 0.015);
                    master.gain.linearRampToValueAtTime(gainPeak * 0.66, startTime + 0.16);
                    master.gain.linearRampToValueAtTime(gainPeak * 0.30, startTime + duration * 0.58);
                    master.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

                    filter.connect(master);
                    master.connect(dry);
                    master.connect(reverb);

                    [
                        { r: 1.0, a: 0.70 },
                        { r: 1.002, a: 0.38 },
                        { r: 2.0, a: 0.28 },
                        { r: 2.76, a: 0.10 },
                    ].forEach((p) => {
                        const osc = ctx.createOscillator();
                        const g = ctx.createGain();
                        osc.type = 'sine';
                        osc.frequency.setValueAtTime(freq * p.r, startTime);
                        g.gain.setValueAtTime(p.a, startTime);
                        osc.connect(g);
                        g.connect(filter);
                        osc.start(startTime);
                        osc.stop(startTime + duration + 0.06);
                    });
                };

                const playChord = (freqs, startTime, duration, gainPeak) => {
                    freqs.forEach((f) => {
                        const osc = ctx.createOscillator();
                        const g = ctx.createGain();
                        osc.type = 'sine';
                        osc.frequency.setValueAtTime(f, startTime);
                        g.gain.setValueAtTime(0.0001, startTime);
                        g.gain.linearRampToValueAtTime(gainPeak, startTime + 0.06);
                        g.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
                        osc.connect(g);
                        g.connect(dry);
                        g.connect(reverb);
                        osc.start(startTime);
                        osc.stop(startTime + duration + 0.05);
                    });
                };

                const seq = [
                    { f: 659.25, t: 0.00 * s, d: 1.35 * s, g: 0.27 },
                    { f: 587.33, t: 0.52 * s, d: 1.35 * s, g: 0.26 },
                    { f: 523.25, t: 1.04 * s, d: 1.35 * s, g: 0.27 },
                    { f: 392.00, t: 1.56 * s, d: 1.30 * s, g: 0.30 },
                    { f: 392.00, t: 2.56 * s, d: 1.35 * s, g: 0.26 },
                    { f: 440.00, t: 3.08 * s, d: 1.35 * s, g: 0.26 },
                    { f: 493.88, t: 3.60 * s, d: 1.35 * s, g: 0.28 },
                    { f: 523.25, t: 4.12 * s, d: 1.60 * s, g: 0.34 },
                ];
                playChord([261.63, 329.63], now + 0.00 * s, 1.30 * s, 0.11 * v);
                playChord([196.00, 293.66], now + 1.56 * s, 1.05 * s, 0.12 * v);
                playChord([196.00, 293.66], now + 2.56 * s, 1.30 * s, 0.11 * v);
                playChord([261.63, 329.63, 392.00], now + 4.12 * s, 1.55 * s, 0.13 * v);
                seq.forEach((n) => playTubular(n.f, now + n.t, n.d, n.g * v));
            } catch (e) {
                // Web Audio 초기화 실패 시 기존 gameStart SFX 폴백
                this.playSfx('gameStart');
            }
        }

        // BGM 볼륨 설정 (0.0 ~ 1.0)
        setBgmVolume(val) {
            this.bgmVolume = Math.max(0, Math.min(1, val));
            localStorage.setItem('pp_bgm_vol', this.bgmVolume.toString());
            if (this.currentBgm) {
                this.currentBgm.volume = this.isMuted ? 0 : this.bgmVolume;
            }
            if (this.isMuted && this.bgmVolume > 0) {
                this.setMute(false);
            }
            this._updateUI();
        }

        // SFX 볼륨 설정 (0.0 ~ 1.0)
        setSfxVolume(val) {
            this.sfxVolume = Math.max(0, Math.min(1, val));
            localStorage.setItem('pp_sfx_vol', this.sfxVolume.toString());
            if (this.isMuted && this.sfxVolume > 0) {
                this.setMute(false);
            }
            this._updateUI();
        }

        // 음소거 설정
        setMute(muted) {
            this.isMuted = !!muted;
            localStorage.setItem('pp_sound_muted', this.isMuted.toString());

            if (this.currentBgm) {
                this.currentBgm.volume = this.isMuted ? 0 : this.bgmVolume;
                if (!this.isMuted && this.currentBgm.paused) {
                    this.currentBgm.play().catch(() => {});
                }
            }
            this._updateUI();
        }

        toggleMute() {
            this.setMute(!this.isMuted);
        }

        // UI 바인딩 및 실시간 동기화
        initUI() {
            const trigger = document.getElementById('sound-popover-trigger');
            const card = document.getElementById('sound-popover-card');
            const closeBtn = document.getElementById('sound-popover-close');
            const bgmSlider = document.getElementById('bgm-volume-slider');
            const sfxSlider = document.getElementById('sfx-volume-slider');
            const muteBtn = document.getElementById('btn-mute-all');

            if (!trigger || !card) return;

            // 팝오버 토글
            trigger.addEventListener('click', (e) => {
                e.stopPropagation();
                card.classList.toggle('show');
                trigger.classList.toggle('active');
            });

            if (closeBtn) {
                closeBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    card.classList.remove('show');
                    trigger.classList.remove('active');
                });
            }

            // 외부 클릭 시 닫기
            document.addEventListener('click', (e) => {
                if (!card.contains(e.target) && !trigger.contains(e.target)) {
                    card.classList.remove('show');
                    trigger.classList.remove('active');
                }
            });

            // 슬라이더 바인딩
            if (bgmSlider) {
                bgmSlider.addEventListener('input', (e) => {
                    const pct = parseInt(e.target.value) / 100;
                    this.setBgmVolume(pct);
                });
            }

            if (sfxSlider) {
                sfxSlider.addEventListener('input', (e) => {
                    const pct = parseInt(e.target.value) / 100;
                    this.setSfxVolume(pct);
                });
            }

            if (muteBtn) {
                muteBtn.addEventListener('click', () => {
                    this.toggleMute();
                });
            }

            this._updateUI();
        }

        _updateUI() {
            const bgmSlider = document.getElementById('bgm-volume-slider');
            const bgmLabel = document.getElementById('bgm-volume-label');
            const sfxSlider = document.getElementById('sfx-volume-slider');
            const sfxLabel = document.getElementById('sfx-volume-label');
            const muteBtn = document.getElementById('btn-mute-all');
            const muteLabel = document.getElementById('mute-all-label');
            const statusIcon = document.getElementById('sound-status-icon');

            const bgmPct = Math.round(this.bgmVolume * 100);
            const sfxPct = Math.round(this.sfxVolume * 100);

            if (bgmSlider) bgmSlider.value = this.isMuted ? 0 : bgmPct;
            if (bgmLabel) bgmLabel.textContent = (this.isMuted ? 0 : bgmPct) + '%';
            if (sfxSlider) sfxSlider.value = this.isMuted ? 0 : sfxPct;
            if (sfxLabel) sfxLabel.textContent = (this.isMuted ? 0 : sfxPct) + '%';

            if (muteBtn) {
                if (this.isMuted) {
                    muteBtn.classList.add('is-muted');
                    if (muteLabel) muteLabel.textContent = '음소거 해제';
                } else {
                    muteBtn.classList.remove('is-muted');
                    if (muteLabel) muteLabel.textContent = '전체 음소거';
                }
            }

            if (statusIcon) {
                statusIcon.className = this.isMuted ? 'fas fa-volume-mute' : 'fas fa-volume-up';
            }
        }
    }

    // 전역 싱글톤 인스턴스 등록
    window.soundManager = new SoundManager();

    // DOM 로드 완료 시 UI 자동 초기화
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => window.soundManager.initUI());
    } else {
        window.soundManager.initUI();
    }
})();
