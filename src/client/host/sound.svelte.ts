const MUTED_KEY = 'ogiday.muted';

type Note = { hz: number; at: number; length: number; type?: OscillatorType; gain?: number };

const CUES = {
  join: [
    { hz: 660, at: 0, length: 0.08 },
    { hz: 990, at: 0.07, length: 0.12 },
  ],
  question: [
    { hz: 392, at: 0, length: 0.12 },
    { hz: 523, at: 0.1, length: 0.12 },
    { hz: 784, at: 0.2, length: 0.25 },
  ],
  tick: [{ hz: 880, at: 0, length: 0.05, type: 'square', gain: 0.12 }],
  reveal: [
    { hz: 523, at: 0, length: 0.45 },
    { hz: 659, at: 0.06, length: 0.45 },
    { hz: 784, at: 0.12, length: 0.5 },
  ],
  leaderboard: [
    { hz: 330, at: 0, length: 0.15 },
    { hz: 440, at: 0.12, length: 0.15 },
    { hz: 554, at: 0.24, length: 0.25 },
  ],
  third: [{ hz: 392, at: 0, length: 0.35 }],
  second: [{ hz: 494, at: 0, length: 0.35 }],
  first: [
    { hz: 523, at: 0, length: 0.14 },
    { hz: 523, at: 0.15, length: 0.14 },
    { hz: 523, at: 0.3, length: 0.14 },
    { hz: 659, at: 0.45, length: 0.9 },
    { hz: 784, at: 0.45, length: 0.9 },
    { hz: 1047, at: 0.45, length: 1.1 },
  ],
} satisfies Record<string, Note[]>;

export type Cue = keyof typeof CUES;

/** Âm thanh tổng hợp bằng Web Audio, nên không cần tải file nào. */
class Sound {
  muted = $state(readMuted());
  #context: AudioContext | undefined;
  #output: AudioNode | undefined;

  constructor() {
    // Trình duyệt chỉ cho phát âm thanh sau khi người dùng đã bấm gì đó.
    for (const type of ['pointerdown', 'keydown']) addEventListener(type, () => this.#unlock());
  }

  toggle(): void {
    this.muted = !this.muted;
    try {
      localStorage.setItem(MUTED_KEY, this.muted ? '1' : '0');
    } catch {
      // Không lưu được thì lần sau dùng lại mặc định.
    }
  }

  play(cue: Cue): void {
    const context = this.#context;
    const output = this.#output;
    // Khi chưa được phép phát thì bỏ qua, để âm thanh không dồn lại rồi vang lên cùng lúc.
    if (this.muted || !context || !output || context.state !== 'running') return;
    const notes: Note[] = CUES[cue];
    for (const { hz, at, length, type = 'triangle', gain = 0.3 } of notes) {
      const start = context.currentTime + at;
      const oscillator = new OscillatorNode(context, { type, frequency: hz });
      const envelope = new GainNode(context, { gain: 0 });
      envelope.gain.linearRampToValueAtTime(0, start);
      envelope.gain.linearRampToValueAtTime(gain, start + 0.01);
      envelope.gain.exponentialRampToValueAtTime(0.001, start + length);
      oscillator.connect(envelope).connect(output);
      oscillator.start(start);
      oscillator.stop(start + length);
    }
  }

  #unlock(): void {
    if (!this.#context) {
      this.#context = new AudioContext();
      const limiter = new DynamicsCompressorNode(this.#context);
      limiter.connect(this.#context.destination);
      this.#output = limiter;
    }
    if (this.#context.state === 'suspended') void this.#context.resume();
  }
}

function readMuted(): boolean {
  try {
    return localStorage.getItem(MUTED_KEY) === '1';
  } catch {
    return false;
  }
}

export const sound = new Sound();
