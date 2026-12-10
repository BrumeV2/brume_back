import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import {
  FileLogWriter,
  formatDailyLogFilename,
  parseDailyLogFilename,
} from './file-log-writer';
import { StructuredLogger } from './structured.logger';

describe('FileLogWriter — fichiers quotidiens, compression (3j) et purge (15j)', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'brume-logs-'));
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('formate et parse correctement les noms de fichiers DD-MM-YYYY.log', () => {
    expect(formatDailyLogFilename(new Date(2026, 11, 10, 14, 30))).toBe(
      '10-12-2026.log',
    );
    expect(formatDailyLogFilename(new Date(2026, 0, 5, 8, 0))).toBe(
      '05-01-2026.log',
    );

    expect(parseDailyLogFilename('10-12-2026.log')).toEqual({
      utcMidnightMs: Date.UTC(2026, 11, 10),
      compressed: false,
    });
    expect(parseDailyLogFilename('07-12-2026.log.gz')).toEqual({
      utcMidnightMs: Date.UTC(2026, 11, 7),
      compressed: true,
    });
    expect(parseDailyLogFilename('32-12-2026.log')).toBeUndefined();
    expect(parseDailyLogFilename('.gitignore')).toBeUndefined();
  });

  it('cree le repertoire et ecrit les logs dans le fichier du jour DD-MM-YYYY.log', () => {
    const nestedDir = join(tempDir, 'storage', 'logs');
    const writer = new FileLogWriter({
      directory: nestedDir,
      now: () => new Date(2026, 11, 10, 10, 50),
    });

    writer.write('{"event":"HTTP_REQUEST","status":200}');
    writer.write('{"event":"CART_ITEM_ADDED"}');

    const dailyFile = join(nestedDir, '10-12-2026.log');
    expect(existsSync(dailyFile)).toBe(true);
    const lines = readFileSync(dailyFile, 'utf8').trim().split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('"HTTP_REQUEST"');
    expect(lines[1]).toContain('"CART_ITEM_ADDED"');
  });

  it('compresse les fichiers apres 3 jours et supprime ceux de 15 jours ou plus', () => {
    const referenceDate = new Date(2026, 11, 10, 9, 0); // 10-12-2026

    // Fichiers recents (0, 1 et 2 jours) -> doivent rester en .log
    writeFileSync(join(tempDir, '10-12-2026.log'), '{"day":0}\n');
    writeFileSync(join(tempDir, '09-12-2026.log'), '{"day":1}\n');
    writeFileSync(join(tempDir, '08-12-2026.log'), '{"day":2}\n');

    // Fichiers >= 3 jours et < 15 jours -> doivent passer en .log.gz
    writeFileSync(join(tempDir, '07-12-2026.log'), '{"day":3}\n');
    writeFileSync(join(tempDir, '01-12-2026.log'), '{"day":9}\n');

    // Archive de 14 jours -> doit etre conservee
    writeFileSync(
      join(tempDir, '26-11-2026.log.gz'),
      gzipSync(Buffer.from('{"day":14}\n')),
    );

    // Fichiers >= 15 jours -> doivent etre supprimes (.log et .log.gz)
    writeFileSync(
      join(tempDir, '25-11-2026.log.gz'),
      gzipSync(Buffer.from('{"day":15}\n')),
    );
    writeFileSync(join(tempDir, '24-11-2026.log'), '{"day":16}\n');

    // Fichier hors format -> jamais touche
    writeFileSync(join(tempDir, '.gitignore'), '*\n!.gitignore\n');

    const writer = new FileLogWriter({
      directory: tempDir,
      compressAfterDays: 3,
      retentionDays: 15,
      now: () => referenceDate,
    });

    const summary = writer.runMaintenance(referenceDate);

    expect(summary.compressed.sort()).toEqual([
      '01-12-2026.log.gz',
      '07-12-2026.log.gz',
    ]);
    expect(summary.deleted.sort()).toEqual([
      '24-11-2026.log',
      '25-11-2026.log.gz',
    ]);

    // Conserves non compresses
    expect(existsSync(join(tempDir, '10-12-2026.log'))).toBe(true);
    expect(existsSync(join(tempDir, '09-12-2026.log'))).toBe(true);
    expect(existsSync(join(tempDir, '08-12-2026.log'))).toBe(true);

    // Compresses et originaux supprimes
    expect(existsSync(join(tempDir, '07-12-2026.log'))).toBe(false);
    expect(existsSync(join(tempDir, '07-12-2026.log.gz'))).toBe(true);
    expect(
      gunzipSync(readFileSync(join(tempDir, '07-12-2026.log.gz'))).toString(
        'utf8',
      ),
    ).toBe('{"day":3}\n');
    expect(existsSync(join(tempDir, '01-12-2026.log'))).toBe(false);
    expect(existsSync(join(tempDir, '01-12-2026.log.gz'))).toBe(true);

    // Archive de 14 jours conservee, >= 15 jours supprimes
    expect(existsSync(join(tempDir, '26-11-2026.log.gz'))).toBe(true);
    expect(existsSync(join(tempDir, '25-11-2026.log.gz'))).toBe(false);
    expect(existsSync(join(tempDir, '24-11-2026.log'))).toBe(false);

    // Fichier hors format intact
    expect(existsSync(join(tempDir, '.gitignore'))).toBe(true);
  });

  it('s integre avec StructuredLogger en ecrivant les logs JSON sanitises dans console et fichier', () => {
    const consoleLines: string[] = [];
    const fileWriter = new FileLogWriter({
      directory: tempDir,
      now: () => new Date(2026, 11, 10, 11, 0),
    });
    const logger = new StructuredLogger({
      level: 'info',
      writer: (line) => consoleLines.push(line),
      fileWriter,
    });

    logger.warn(
      JSON.stringify({
        event: 'AUTH_LOGIN_REJECTED',
        reason: 'INVALID_CREDENTIALS',
        password: 'MonMotDePasseSecret',
      }),
      'PasswordAuthService',
    );

    expect(consoleLines).toHaveLength(1);
    const fileContent = readFileSync(join(tempDir, '10-12-2026.log'), 'utf8');
    expect(fileContent.trim()).toBe(consoleLines[0]);
    expect(fileContent).toContain('AUTH_LOGIN_REJECTED');
    expect(fileContent).not.toContain('MonMotDePasseSecret');
  });
});
