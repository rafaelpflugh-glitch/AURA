import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  deriveMasterKey,
  deriveSubkey,
  encryptBuffer,
  decryptBuffer,
} from './crypto.js';
import { PrivacyShield } from './privacyShield.js';
import { SessionManager } from './session.js';
import { VaultDatabase } from '../db/vaultDb.js';
import { buildAttachmentParts } from '../studio/studio.js';
import { clearDigitalProductsDemo, DEMO_PREFIX, loadDigitalProductsDemo } from '../studio/demoSeed.js';
import { reprocessMeeting, safeParseJson, transcribeFullMeetingAudio } from '../meeting/copilot.js';
import { getPrioritizedLanInterfaces, isVirtualInterface } from '../network/lan.js';
import QRCode from 'qrcode';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aura-vault-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('AES-256-GCM Crypto Layer', () => {
  it('encrypts, decrypts, and rejects tampered payloads', () => {
    const salt = crypto.randomBytes(16);
    const master = deriveMasterKey('SenhaForte!2026', salt);
    const subkey = deriveSubkey(master, 'test-subkey');

    const secret = Buffer.from('Dados ultra confidenciais da reuniao Q4', 'utf8');
    const packed = encryptBuffer(secret, subkey);
    assert.equal(packed.subarray(0, 4).toString('ascii'), 'AURA');

    const decrypted = decryptBuffer(packed, subkey);
    assert.deepEqual(decrypted, secret);

    // Tamper last byte
    const tampered = Buffer.from(packed);
    tampered[tampered.length - 1] ^= 0xff;
    assert.throws(() => decryptBuffer(tampered, subkey));
  });
});

describe('PrivacyShield Redaction & Unmasking', () => {
  it('masks CPF, CNPJ, email, phone, API keys, and custom terms then restores locally', () => {
    const shield = new PrivacyShield(true, ['Projeto Fênix', 'Acme Corp']);
    const original =
      'Enviar proposta do Projeto Fênix para Acme Corp, contato joao.silva@empresa.com.br, CPF 123.456.789-00, tel (11) 98765-4321, chave AIzaSyDummyKey1234567890ABCD.';

    const { redacted, map, count } = shield.redact(original);
    assert.ok(count >= 5);
    assert.ok(!redacted.includes('Projeto Fênix'));
    assert.ok(!redacted.includes('Acme Corp'));
    assert.ok(!redacted.includes('joao.silva@empresa.com.br'));
    assert.ok(!redacted.includes('123.456.789-00'));
    assert.ok(!redacted.includes('AIzaSyDummyKey1234567890ABCD'));

    const restored = shield.unmask(redacted, map);
    assert.equal(restored, original);
  });

  it('safely redacts and unmasks nested objects containing null and undefined properties', () => {
    const shield = new PrivacyShield(true, ['Projeto Alfa']);
    const payload = {
      created: {
        title: 'Reunião Projeto Alfa com joao@empresa.com',
        externalId: null,
        dueAt: null,
        notes: undefined,
      },
      conflictWarning: null,
      items: [null, 'Contato CPF 123.456.789-00'],
    };

    const { value: redacted, map, count } = shield.redactValue(payload);
    assert.equal(count, 3);
    assert.equal(redacted.created.externalId, null);
    assert.equal(redacted.created.dueAt, null);
    assert.equal(redacted.conflictWarning, null);
    assert.equal(redacted.items[0], null);
    assert.ok(!redacted.created.title.includes('Projeto Alfa'));
    assert.ok(!redacted.created.title.includes('joao@empresa.com'));

    const restored = shield.unmaskValue(redacted, map);
    assert.deepEqual(restored, payload);
  });
});

describe('VaultDatabase Encryption, Local-Only Filtering & Calendar Logic', () => {
  it('persists encrypted vault on disk without leaking plaintext secrets', async () => {
    const dir = makeTempDir();
    const vault = new VaultDatabase(dir);

    const secretMarker = 'SEGREDO_CORPORATIVO_NAO_VAZAR_12345';
    const fakeGeminiKey = 'AIzaSyTestSecretKey9876543210XYZ';

    await vault.setup('Mestra#2026', fakeGeminiKey);
    vault.createNote({
      profileId: 'work',
      title: 'Nota Secreta',
      content: secretMarker,
      confidentiality: 'local_only',
    });
    vault.createNote({
      profileId: 'work',
      title: 'Nota Pública Trabalho',
      content: 'Pauta da sprint',
      confidentiality: 'normal',
    });

    // Ensure local_only is hidden from cloud AI queries
    const cloudVisibleNotes = vault.listNotes({ profileId: 'work', excludeLocalOnly: true });
    assert.equal(cloudVisibleNotes.length, 1);
    assert.equal(cloudVisibleNotes[0].title, 'Nota Pública Trabalho');

    // Lock and verify encrypted file on disk does NOT contain plaintext
    vault.lock();
    assert.equal(vault.isUnlocked(), false);

    const rawVaultBytes = fs.readFileSync(path.join(dir, 'aura.vault.enc'));
    assert.equal(rawVaultBytes.includes(Buffer.from(secretMarker, 'utf8')), false);
    assert.equal(rawVaultBytes.includes(Buffer.from(fakeGeminiKey, 'utf8')), false);

    // Wrong passphrase must fail
    await assert.rejects(() => vault.unlock('SenhaErrada'));

    // Correct passphrase restores everything
    await vault.unlock('Mestra#2026');
    assert.equal(vault.getSecret('gemini_api_key'), fakeGeminiKey);
    const allNotes = vault.listNotes({ profileId: 'work', excludeLocalOnly: false });
    assert.equal(allNotes.length, 2);
    vault.lock();
  });

  it('detects overlapping events and computes free slots', async () => {
    const dir = makeTempDir();
    const vault = new VaultDatabase(dir);
    await vault.setup('Mestra#2026');

    const date = '2026-12-10';
    vault.createEvent({
      profileId: 'work',
      title: 'Daily',
      startAt: `${date}T10:00:00`,
      endAt: `${date}T11:00:00`,
    });

    const conflicts = vault.findOverlappingEvents('work', `${date}T10:30:00`, `${date}T11:30:00`);
    assert.equal(conflicts.length, 1);
    assert.equal(conflicts[0].title, 'Daily');

    const slots = vault.findFreeSlots('work', date, 60, 9, 13);
    assert.equal(slots.length, 2); // 09-10 and 11-13

    const clamped = vault.findFreeSlots(
      'work',
      date,
      60,
      9,
      13,
      new Date(`${date}T12:00:00`).getTime()
    );
    assert.equal(clamped.length, 1); // only 12-13 remains

    const afterWorkday = vault.findFreeSlots(
      'work',
      date,
      60,
      9,
      13,
      new Date(`${date}T15:00:00`).getTime()
    );
    assert.equal(afterWorkday.length, 0);
    vault.lock();
  });

  it('persists brainstorms and visual dashboards encrypted with local_only isolation', async () => {
    const dir = makeTempDir();
    const vault = new VaultDatabase(dir);
    await vault.setup('Mestra#2026');

    vault.createBrainstorm({
      profileId: 'work',
      title: 'Ideias Públicas',
      confidentiality: 'normal',
      ideas: [],
    });
    vault.createBrainstorm({
      profileId: 'work',
      title: 'Ideia Secreta',
      confidentiality: 'local_only',
      ideas: [],
    });
    vault.createDashboard({
      profileId: 'work',
      title: 'Painel Público',
      confidentiality: 'normal',
      widgets: [{ id: 'w1', type: 'kpi', title: 'Receita', value: 'R$ 10k' }],
    });
    vault.createDashboard({
      profileId: 'work',
      title: 'Painel Local',
      confidentiality: 'local_only',
      widgets: [],
    });

    assert.equal(vault.listBrainstorms({ profileId: 'work', excludeLocalOnly: true }).length, 1);
    assert.equal(vault.listBrainstorms({ profileId: 'work', excludeLocalOnly: false }).length, 2);
    assert.equal(vault.listDashboards({ profileId: 'work', excludeLocalOnly: true }).length, 1);
    assert.equal(vault.listDashboards({ profileId: 'work', excludeLocalOnly: false }).length, 2);

    vault.lock();
    const rawBytes = fs.readFileSync(path.join(dir, 'aura.vault.enc'));
    assert.equal(rawBytes.includes(Buffer.from('Ideia Secreta', 'utf8')), false);
    assert.equal(rawBytes.includes(Buffer.from('Painel Local', 'utf8')), false);
  });
});

describe('Studio Attachment Processing', () => {
  it('redacts PII in CSV text attachments and keeps binary PDF as inlineData', () => {
    const shield = new PrivacyShield(true, ['Projeto Secreto']);
    const map = new Map<string, string>();

    const csvText = 'nome,email,cpf,projeto\nAna,ana@empresa.com,123.456.789-00,Projeto Secreto';
    const pdfStub = Buffer.from('%PDF-1.4 stub').toString('base64');

    const parts = buildAttachmentParts(
      [
        { name: 'dados.csv', mimeType: 'text/csv', dataBase64: Buffer.from(csvText, 'utf8').toString('base64') },
        { name: 'contrato.pdf', mimeType: 'application/pdf', dataBase64: pdfStub },
      ],
      shield,
      map
    );

    assert.equal(parts.length, 3);
    const csvPartText = (parts[0] as { text: string }).text;
    assert.ok(!csvPartText.includes('ana@empresa.com'));
    assert.ok(!csvPartText.includes('123.456.789-00'));
    assert.ok(!csvPartText.includes('Projeto Secreto'));
    assert.equal((parts[1] as { inlineData: { mimeType: string } }).inlineData.mimeType, 'application/pdf');
  });
});

describe('Post-Meeting Vault & Privacy', () => {
  it('persists structured postData and audioMime encrypted across vault lock/unlock', async () => {
    const dir = makeTempDir();
    const vault = new VaultDatabase(dir);
    await vault.setup('Mestra#2026');

    const mtg = vault.createMeeting({
      profileId: 'work',
      title: 'Comitê Q1',
      audioSource: 'room_mic',
      confidentiality: 'restricted',
    });

    vault.saveEncryptedAudio(mtg.id, Buffer.from('FAKE_MP3_HEADER_DATA'), 'audio/mpeg');
    const updated = vault.updateMeeting(mtg.id, {
      status: 'completed',
      executiveSummary: '## Resumo Executivo\nAprovação do orçamento Q1.',
      postData: {
        participants: ['Rafael', 'Marina'],
        topics: [{ id: 't1', title: 'Orçamento Q1', summary: 'Escopo fechado', keyPoints: ['Capex R$ 50k'] }],
        resolutions: [
          {
            id: 'r1',
            title: 'Aprovar fase 1 do projeto',
            rationale: 'ROI validado em 6 meses',
            owner: 'Marina',
            deadline: '2026-12-20',
            status: 'approved',
          },
        ],
        ideas: [
          {
            id: 'i1',
            title: 'Automatizar envio da ata',
            description: 'Gerar resumo semanal automático',
            author: 'Rafael',
            impact: 'high',
          },
        ],
        risks: [
          {
            id: 'rk1',
            description: 'Atraso de fornecedor',
            severity: 'medium',
            mitigation: 'Homologar fornecedor reserva',
          },
        ],
        cleanedTranscriptCount: 12,
        lastProcessedAt: '2026-12-06T22:00:00.000Z',
        processingMode: 'full_audio_high_precision',
      },
    });

    assert.ok(updated);
    assert.equal(updated.audioMime, 'audio/mpeg');
    assert.equal(updated.postData.resolutions.length, 1);
    assert.equal(updated.postData.ideas[0].impact, 'high');

    vault.lock();
    const rawEnc = fs.readFileSync(path.join(dir, 'aura.vault.enc'));
    assert.equal(rawEnc.includes(Buffer.from('ROI validado em 6 meses', 'utf8')), false);

    await vault.unlock('Mestra#2026');
    const restored = vault.getMeetingById(mtg.id)!;
    assert.equal(restored.audioMime, 'audio/mpeg');
    assert.equal(restored.postData.processingMode, 'full_audio_high_precision');
    assert.equal(restored.postData.participants.length, 2);
    assert.equal(restored.postData.resolutions[0].owner, 'Marina');
    assert.equal(restored.postData.risks[0].severity, 'medium');
    assert.equal(vault.readEncryptedAudio(mtg.id)?.toString('utf8'), 'FAKE_MP3_HEADER_DATA');
    vault.lock();
  });

  it('blocks cloud transcription and reprocessing for local_only meetings', async () => {
    const dir = makeTempDir();
    const vault = new VaultDatabase(dir);
    await vault.setup('Mestra#2026');
    vault.setSecret('gemini_api_key', 'AIzaFakeKey1234567890');

    const mtg = vault.createMeeting({
      profileId: 'work',
      title: 'Reunião Ultrassecreta',
      confidentiality: 'local_only',
    });

    await assert.rejects(
      () =>
        transcribeFullMeetingAudio({
          vault,
          meetingId: mtg.id,
          audioBuffer: Buffer.from('audio-bytes'),
          mimeType: 'audio/webm',
        }),
      /Local-Only/i
    );

    await assert.rejects(
      () =>
        reprocessMeeting({
          vault,
          meetingId: mtg.id,
        }),
      /Local-Only/i
    );
    vault.lock();
  });

  it('parses raw and fenced JSON safely with fallback via safeParseJson', () => {
    const plain = safeParseJson<{ ok: boolean }>('{"ok":true}', { ok: false });
    assert.equal(plain.ok, true);

    const fenced = safeParseJson<{ items: number[] }>('```json\n{"items":[1,2]}\n```', { items: [] });
    assert.deepEqual(fenced.items, [1, 2]);

    const malformed = safeParseJson<{ fallback: string }>('not-valid-json {', { fallback: 'safe' });
    assert.equal(malformed.fallback, 'safe');
  });

  it('persists meetingLens and manages [DEMO] dataset without deleting real data', async () => {
    const dir = makeTempDir();
    const vault = new VaultDatabase(dir);
    await vault.setup('Mestra#2026');

    const realMeeting = vault.createMeeting({
      profileId: 'work',
      title: 'Reunião Real da Empresa',
      meetingLens: 'brainstorm_products',
    });
    assert.equal(realMeeting.postData.meetingLens, 'brainstorm_products');

    const firstDemo = loadDigitalProductsDemo(vault, 'work');
    assert.equal(firstDemo.alreadyLoaded, false);

    // Idempotent second call must not duplicate [DEMO] records
    const secondDemo = loadDigitalProductsDemo(vault, 'work');
    assert.equal(secondDemo.alreadyLoaded, true);
    assert.equal(secondDemo.meetingId, firstDemo.meetingId);

    assert.equal(vault.listMeetings({ profileId: 'work' }).length, 2);
    assert.equal(vault.listDashboards({ profileId: 'work' }).length, 1);
    assert.equal(vault.listBrainstorms({ profileId: 'work' }).length, 1);

    const cleared = clearDigitalProductsDemo(vault, 'work');
    assert.equal(cleared.deletedMeetings, 1);
    assert.equal(cleared.deletedDashboards, 1);
    assert.equal(cleared.deletedBrainstorms, 1);

    const remainingMeetings = vault.listMeetings({ profileId: 'work' });
    assert.equal(remainingMeetings.length, 1);
    assert.equal(remainingMeetings[0].title, 'Reunião Real da Empresa');
    assert.equal(remainingMeetings[0].title.startsWith(DEMO_PREFIX), false);
    vault.lock();
  });
});

describe('Mobile Connect & Offline QR Code', () => {
  it('detects VirtualBox/virtual LAN adapters accurately', () => {
    assert.equal(isVirtualInterface('Ethernet 2', '192.168.56.1', '0a:00:27:00:00:09'), true);
    assert.equal(isVirtualInterface('vEthernet (WSL)', '172.24.10.1', '00:15:5d:12:34:56'), true);
    assert.equal(isVirtualInterface('Ethernet', '192.168.100.41', 'f4:b5:20:66:80:77'), false);
  });

  it('lists LAN interfaces and generates offline PNG QR code data URLs', async () => {
    const interfaces = getPrioritizedLanInterfaces();
    assert.ok(Array.isArray(interfaces));
    for (const item of interfaces) {
      assert.equal(typeof item.interfaceName, 'string');
      assert.equal(typeof item.ip, 'string');
      assert.equal(typeof item.isVirtual, 'boolean');
    }

    const url = interfaces[0] ? `https://${interfaces[0].ip}:3443` : 'https://localhost:3443';
    const dataUrl = await QRCode.toDataURL(url, { width: 280, margin: 2 });
    assert.ok(dataUrl.startsWith('data:image/png;base64,'));
  });
});

describe('Multi-Device Sessions & Safe Concurrent Unlock', () => {
  it('allows simultaneous PC + mobile sessions and prevents wrong-password lockout/corruption', async () => {
    const dir = makeTempDir();
    const vault = new VaultDatabase(dir);
    await vault.setup('Mestra#2026');
    const sessions = new SessionManager(vault);

    // Device 1 (PC) unlocks
    const pcToken = sessions.issueSession();
    assert.equal(sessions.isAuthorized(pcToken), true);

    vault.createNote({ profileId: 'work', title: 'Nota ativa antes do celular' });

    // Device 2 (Mobile) unlocks with valid passphrase while vault is already open
    await vault.unlock('Mestra#2026');
    const mobileToken = sessions.issueSession();

    // Both PC and Mobile stay authorized simultaneously
    assert.equal(sessions.isAuthorized(pcToken), true);
    assert.equal(sessions.isAuthorized(mobileToken), true);
    assert.notEqual(pcToken, mobileToken);

    // Wrong passphrase on another device must NOT lock vault, revoke sessions, or corrupt disk
    await assert.rejects(() => vault.unlock('SenhaErrada999'), /Senha mestra incorreta/);
    assert.equal(vault.isUnlocked(), true);
    assert.equal(sessions.isAuthorized(pcToken), true);
    assert.equal(sessions.isAuthorized(mobileToken), true);
    assert.equal(vault.listNotes({ profileId: 'work' }).length, 1);

    // Explicit lock revokes all devices and persists cleanly; re-unlock restores intact data
    sessions.revokeSession();
    assert.equal(vault.isUnlocked(), false);
    assert.equal(sessions.isAuthorized(pcToken), false);
    assert.equal(sessions.isAuthorized(mobileToken), false);

    await vault.unlock('Mestra#2026');
    assert.equal(vault.listNotes({ profileId: 'work' }).length, 1);
    vault.lock();
  });
});
