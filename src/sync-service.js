'use strict';

const path = require('path');

const PHOTO_EXT = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp', '.heic', '.svg', '.tiff']);
const VIDEO_EXT = new Set(['.mp4', '.mkv', '.avi', '.mov', '.webm', '.flv', '.wmv', '.m4v', '.3gp']);
const AUDIO_EXT = new Set(['.mp3', '.flac', '.wav', '.ogg', '.aac', '.m4a', '.opus', '.wma']);
const DOC_EXT = new Set(['.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.txt', '.md', '.csv', '.rtf', '.odt', '.epub']);
const APP_EXT = new Set(['.exe', '.msi', '.apk', '.bat', '.cmd', '.ps1', '.deb', '.rpm', '.dmg', '.appimage']);
const ARCHIVE_EXT = new Set(['.zip', '.rar', '.7z', '.tar', '.gz', '.bz2', '.xz', '.iso']);

function categorizeFile(fileName, mime = '') {
  const ext = path.extname(String(fileName || '')).toLowerCase();
  const m = String(mime || '').toLowerCase();

  if (PHOTO_EXT.has(ext) || m.startsWith('image/')) return 'Fotos';
  if (VIDEO_EXT.has(ext) || m.startsWith('video/')) return 'Vídeos';
  if (AUDIO_EXT.has(ext) || m.startsWith('audio/')) return 'Músicas';
  if (DOC_EXT.has(ext) || m.includes('pdf') || m.includes('document') || m.startsWith('text/')) return 'Documentos';
  if (APP_EXT.has(ext) || m.includes('msdownload') || m.includes('android.package')) return 'Programas';
  if (ARCHIVE_EXT.has(ext) || m.includes('zip') || m.includes('compressed') || m.includes('archive')) return 'Compactados';
  return 'Outros';
}

function sanitizeSegment(name) {
  return String(name || 'Conversa')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .trim() || 'Conversa';
}

async function importSelectedChats({ storage, index, selectedChats, log = () => {} }) {
  let imported = 0;
  const activeList = (selectedChats || []).filter((c) => c && c.enabled);

  for (const chat of activeList) {
    try {
      const items = await storage.fetchChatDocuments(chat.id === 'saved' ? 'me' : chat.id, 250);
      const chatFolder = sanitizeSegment(chat.title);

      for (const item of items) {
        const category = categorizeFile(item.fileName, item.mime);
        const safeName = sanitizeSegment(item.fileName);
        const targetPath = `/Telegram/${chatFolder}/${category}/${safeName}`;

        const existing = index.stat(targetPath);
        if (existing && existing.type === 'file' && existing.sourceMsgId === item.msgId) {
          continue;
        }

        index.putFile(
          targetPath,
          {
            size: item.size,
            mtime: item.date || Date.now(),
            mime: item.mime,
            sourceChatId: chat.id === 'saved' ? 'me' : chat.id,
            sourceMsgId: item.msgId,
            parts: [{ msgId: item.msgId, offset: 0, size: item.size }],
            encrypted: false,
          },
          { silent: true }
        );
        imported++;
      }
    } catch (err) {
      log(`Aviso ao sincronizar "${chat.title}": ${err.message}`);
    }
  }

  if (imported > 0) {
    index.save();
  }
  return imported;
}

module.exports = { categorizeFile, sanitizeSegment, importSelectedChats };
