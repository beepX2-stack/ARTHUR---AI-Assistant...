import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  ChatMessage,
  ChatThread,
  GeneratedImageRecord,
  ResponseLogEntry,
  UserPermissions,
  UserProfile,
} from '../types.ts';

interface StoredUser extends UserProfile {
  passwordHash: string;
  passwordSalt: string;
}

interface SessionRecord {
  token: string;
  userId: string;
  createdAt: number;
  expiresAt: number;
}

interface DatabaseSchema {
  users: StoredUser[];
  threads: ChatThread[];
  logs: ResponseLogEntry[];
  images: GeneratedImageRecord[];
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'beaconn-db.json');

const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

function hashPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function verifyPassword(password: string, salt: string, expectedHex: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function createSeedDatabase(): DatabaseSchema {
  const now = Date.now();
  const demoId = 'user-demo-student';
  const demoSalt = crypto.randomBytes(16).toString('hex');
  // Demo password is only for the local student demo login helper route, not an unreachable random secret
  const demoHash = hashPassword('beaconn-demo-student', demoSalt);

  const starterTitles = [
    'AI development roadmaps',
    'Project idea brainstorming',
    'UI design feedback',
    'Travel itinerary planner',
    'Code debugging help',
    'Connecting Frontend to Backend',
  ];

  const seedThreads: ChatThread[] = starterTitles.map((title, idx) => {
    const t = new Date(now - (idx + 1) * 3600 * 1000).toISOString();
    return {
      id: `thread-seed-${idx + 1}`,
      userId: demoId,
      title,
      createdAt: t,
      updatedAt: t,
      messages: [
        {
          id: `msg-seed-${idx + 1}-u`,
          role: 'user',
          content: `Help me outline ${title.toLowerCase()} for my student AI project.`,
          createdAt: t,
        },
        {
          id: `msg-seed-${idx + 1}-a`,
          role: 'assistant',
          content: `Here is a focused starting plan for **${title}**:\n\n1. Define the core user workflow and minimum viable scope.\n2. Connect your React client to typed Express API endpoints.\n3. Stream responses with real-time logging so you can verify latency and reliability.`,
          model: 'gemini-4-hydrogen',
          latencyMs: 380 + idx * 45,
          createdAt: t,
        },
      ],
    };
  });

  const seedLogs: ResponseLogEntry[] = [
    {
      id: 'log-seed-1',
      userId: demoId,
      userName: 'Someone.io.GUI',
      userEmail: 'lohaniakshay003@gmail.com',
      category: 'auth',
      action: 'Workspace Initialized',
      status: 'ok',
      detail: 'Arthur-Personal AI Assistant workspace ready with authentication and telemetry.',
      timestamp: new Date(now - 7200 * 1000).toISOString(),
    },
  ];

  return {
    users: [
      {
        id: demoId,
        name: 'Someone.io.GUI',
        email: 'lohaniakshay003@gmail.com',
        role: 'student',
        passwordHash: demoHash,
        passwordSalt: demoSalt,
        permissions: {
          camera: 'pending',
          microphone: 'pending',
          completedAt: null,
        },
        createdAt: new Date(now - 86400 * 1000).toISOString(),
      },
    ],
    threads: seedThreads,
    logs: seedLogs,
    images: [],
  };
}

class BeaconnStore {
  private db: DatabaseSchema;
  private sessions = new Map<string, SessionRecord>();
  private logSubscribers = new Set<(entry: ResponseLogEntry) => void>();

  constructor() {
    this.db = this.loadDatabase();
  }

  private loadDatabase(): DatabaseSchema {
    try {
      if (fs.existsSync(DB_FILE)) {
        const raw = fs.readFileSync(DB_FILE, 'utf8');
        const parsed = JSON.parse(raw) as DatabaseSchema;
        if (Array.isArray(parsed.users) && Array.isArray(parsed.threads)) {
          const demoUser = parsed.users.find(
            (user) => user.id === 'user-demo-student'
          );
          let updatedDemoName = false;
          if (demoUser && demoUser.name !== 'Someone.io.GUI') {
            demoUser.name = 'Someone.io.GUI';
            updatedDemoName = true;
          }
          if (Array.isArray(parsed.logs)) {
            for (const log of parsed.logs) {
              if (
                log.userId === 'user-demo-student' &&
                log.userName !== 'Someone.io.GUI'
              ) {
                log.userName = 'Someone.io.GUI';
                updatedDemoName = true;
              }
            }
          }
          if (updatedDemoName) {
            this.persistDatabase(parsed);
          }
          return parsed;
        }
      }
    } catch (err) {
      console.error('Failed to read database file, recreating seed store:', err);
    }
    const seed = createSeedDatabase();
    this.persistDatabase(seed);
    return seed;
  }

  private persistDatabase(target: DatabaseSchema = this.db): void {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const tmp = `${DB_FILE}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(target, null, 2), 'utf8');
      fs.renameSync(tmp, DB_FILE);
    } catch (err) {
      console.error('Failed to persist Beaconn database:', err);
    }
  }

  private toPublicUser(user: StoredUser): UserProfile {
    const { passwordHash: _ph, passwordSalt: _ps, ...profile } = user;
    return {
      ...profile,
      permissions: {
        camera: user.permissions.camera,
        microphone: user.permissions.microphone,
        completedAt: user.permissions.completedAt,
        ...(user.permissions.deviceSummary
          ? { deviceSummary: user.permissions.deviceSummary }
          : {}),
      },
    };
  }

  subscribeLogs(listener: (entry: ResponseLogEntry) => void): () => void {
    this.logSubscribers.add(listener);
    return () => {
      this.logSubscribers.delete(listener);
    };
  }

  addLog(entry: Omit<ResponseLogEntry, 'id' | 'timestamp'>): ResponseLogEntry {
    const fullEntry: ResponseLogEntry = {
      ...entry,
      id: `log-${crypto.randomUUID()}`,
      timestamp: new Date().toISOString(),
    };
    this.db.logs.unshift(fullEntry);
    if (this.db.logs.length > 250) {
      this.db.logs = this.db.logs.slice(0, 250);
    }
    this.persistDatabase();
    for (const sub of this.logSubscribers) {
      try {
        sub(fullEntry);
      } catch {
        // ignore broken SSE stream
      }
    }
    return fullEntry;
  }

  getLogs(userId: string): ResponseLogEntry[] {
    return this.db.logs.filter(
      (log) => {
        const metadata = log.metadata ?? {};
        return (
          log.userId === userId &&
          log.category !== 'gps' &&
          !('location' in metadata) &&
          !('lat' in metadata) &&
          !('lng' in metadata)
        );
      }
    );
  }

  registerUser(name: string, email: string, password: string): { user: UserProfile; token: string } {
    const normalizedEmail = email.trim().toLowerCase();
    const existing = this.db.users.find((u) => u.email === normalizedEmail);
    if (existing) {
      throw new Error('An account with this email already exists.');
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const passwordHash = hashPassword(password, salt);
    const newUser: StoredUser = {
      id: `user-${crypto.randomUUID()}`,
      name: name.trim(),
      email: normalizedEmail,
      role: 'student',
      passwordHash,
      passwordSalt: salt,
      permissions: {
        camera: 'pending',
        microphone: 'pending',
        completedAt: null,
      },
      createdAt: new Date().toISOString(),
    };

    this.db.users.push(newUser);
    this.persistDatabase();

    const token = this.createSession(newUser.id);
    const pub = this.toPublicUser(newUser);
    this.addLog({
      userId: pub.id,
      userName: pub.name,
      userEmail: pub.email,
      category: 'auth',
      action: 'Account Registered',
      status: 'ok',
      detail: `New user ${pub.email} created an account and started onboarding.`,
    });
    return { user: pub, token };
  }

  loginUser(email: string, password: string): { user: UserProfile; token: string } {
    const normalizedEmail = email.trim().toLowerCase();
    const user = this.db.users.find((u) => u.email === normalizedEmail);
    if (!user || !verifyPassword(password, user.passwordSalt, user.passwordHash)) {
      throw new Error('Invalid email or password.');
    }
    const token = this.createSession(user.id);
    const pub = this.toPublicUser(user);
    this.addLog({
      userId: pub.id,
      userName: pub.name,
      userEmail: pub.email,
      category: 'auth',
      action: 'User Signed In',
      status: 'ok',
      detail: `${pub.email} authenticated successfully.`,
    });
    return { user: pub, token };
  }

  loginDemoStudent(skipOnboarding = false): { user: UserProfile; token: string } {
    const user = this.db.users.find((u) => u.id === 'user-demo-student');
    if (!user) {
      throw new Error('Demo student profile not available.');
    }
    if (skipOnboarding && !user.permissions.completedAt) {
      user.permissions = {
        camera: 'granted',
        microphone: 'granted',
        completedAt: new Date().toISOString(),
        deviceSummary: 'Autostart preview session',
      };
      this.persistDatabase();
    }
    const token = this.createSession(user.id);
    const pub = this.toPublicUser(user);
    this.addLog({
      userId: pub.id,
      userName: pub.name,
      userEmail: pub.email,
      category: 'auth',
      action: 'Demo Student Sign-In',
      status: 'ok',
      detail: `${pub.email} entered Arthur-Personal AI Assistant.`,
    });
    return { user: pub, token };
  }

  private createSession(userId: string): string {
    const token = crypto.randomBytes(32).toString('hex');
    const now = Date.now();
    this.sessions.set(token, {
      token,
      userId,
      createdAt: now,
      expiresAt: now + SESSION_TTL_MS,
    });
    return token;
  }

  getUserByToken(token: string | undefined): UserProfile | null {
    if (!token) return null;
    const session = this.sessions.get(token);
    if (!session) return null;
    if (Date.now() > session.expiresAt) {
      this.sessions.delete(token);
      return null;
    }
    const user = this.db.users.find((u) => u.id === session.userId);
    return user ? this.toPublicUser(user) : null;
  }

  revokeSession(token: string): void {
    const session = this.sessions.get(token);
    if (session) {
      const user = this.db.users.find((u) => u.id === session.userId);
      if (user) {
        this.addLog({
          userId: user.id,
          userName: user.name,
          userEmail: user.email,
          category: 'auth',
          action: 'User Signed Out',
          status: 'info',
          detail: `${user.email} ended their active session.`,
        });
      }
      this.sessions.delete(token);
    }
  }

  updatePermissions(
    userId: string,
    permissions: UserPermissions
  ): UserProfile {
    const user = this.db.users.find((u) => u.id === userId);
    if (!user) {
      throw new Error('User not found.');
    }
    user.permissions = {
      ...permissions,
      completedAt: permissions.completedAt || new Date().toISOString(),
    };
    this.persistDatabase();

    const pub = this.toPublicUser(user);
    this.addLog({
      userId: pub.id,
      userName: pub.name,
      userEmail: pub.email,
      category: 'permissions',
      action: 'Device Permissions Submitted',
      status: 'ok',
      detail: `Camera: ${permissions.camera} · Mic: ${permissions.microphone}`,
      metadata: {
        camera: permissions.camera,
        microphone: permissions.microphone,
      },
    });
    return pub;
  }

  getThreads(userId: string): ChatThread[] {
    return this.db.threads
      .filter((t) => t.userId === userId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  getThread(userId: string, threadId: string): ChatThread | undefined {
    return this.db.threads.find((t) => t.id === threadId && t.userId === userId);
  }

  createThread(userId: string, title = 'New conversation'): ChatThread {
    const now = new Date().toISOString();
    const thread: ChatThread = {
      id: `thread-${crypto.randomUUID()}`,
      userId,
      title,
      messages: [],
      createdAt: now,
      updatedAt: now,
    };
    this.db.threads.unshift(thread);
    this.persistDatabase();
    return thread;
  }

  appendMessages(
    userId: string,
    threadId: string,
    messages: ChatMessage[],
    updatedTitle?: string
  ): ChatThread {
    const thread = this.getThread(userId, threadId);
    if (!thread) {
      throw new Error('Chat thread not found.');
    }
    thread.messages.push(...messages);
    if (updatedTitle) {
      thread.title = updatedTitle;
    }
    thread.updatedAt = new Date().toISOString();
    this.persistDatabase();
    return thread;
  }

  deleteThread(userId: string, threadId: string): boolean {
    const before = this.db.threads.length;
    this.db.threads = this.db.threads.filter(
      (t) => !(t.id === threadId && t.userId === userId)
    );
    if (this.db.threads.length !== before) {
      this.persistDatabase();
      return true;
    }
    return false;
  }

  getImages(userId: string): GeneratedImageRecord[] {
    return this.db.images
      .filter((img) => img.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  addImage(
    userId: string,
    record: Omit<GeneratedImageRecord, 'id' | 'userId' | 'createdAt'>
  ): GeneratedImageRecord {
    const full: GeneratedImageRecord = {
      ...record,
      id: `img-${crypto.randomUUID()}`,
      userId,
      createdAt: new Date().toISOString(),
    };
    this.db.images.unshift(full);
    if (this.db.images.length > 40) {
      this.db.images = this.db.images.slice(0, 40);
    }
    this.persistDatabase();
    return full;
  }
}

export const store = new BeaconnStore();
