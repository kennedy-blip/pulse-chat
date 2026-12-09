const MAX_BACKUP_BYTES = 5 * 1024 * 1024;
const MAX_CHANNELS = 500;
const MAX_MESSAGES = 50000;
const MAX_TASKS = 10000;

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function requireRecords(value, label, limit) {
  if (!Array.isArray(value) || value.length > limit || !value.every(isRecord)) {
    throw new Error(`Backup ${label} must be an array of valid objects (maximum ${limit}).`);
  }
  return value;
}

function requireText(value, label, max = 20000) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) {
    throw new Error(`Backup contains an invalid ${label}.`);
  }
}

export function createWorkspaceBackup(snapshot, exportedAt = new Date().toISOString()) {
  return {
    format: 'pulse-chat-workspace',
    schemaVersion: 1,
    exportedAt,
    workspace: {
      channels: snapshot.channels || [],
      messages: snapshot.messages || [],
      tasks: snapshot.tasks || [],
      savedMessageIds: snapshot.savedMessageIds || [],
      theme: snapshot.theme === 'light' ? 'light' : 'dark'
    }
  };
}

export function parseWorkspaceBackup(raw) {
  if (typeof raw !== 'string' || new TextEncoder().encode(raw).byteLength > MAX_BACKUP_BYTES) {
    throw new Error('Backup file is too large. Choose a file smaller than 5 MB.');
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('This file is not valid JSON.');
  }

  if (!isRecord(parsed)) throw new Error('Backup must contain a JSON object.');
  if (parsed.format !== undefined && parsed.format !== 'pulse-chat-workspace') throw new Error('This is not a Pulse Chat workspace backup.');
  if (parsed.schemaVersion !== undefined && parsed.schemaVersion !== 1) throw new Error('This backup version is not supported.');
  const source = parsed.format === 'pulse-chat-workspace' ? parsed.workspace : parsed;
  if (!isRecord(source)) throw new Error('Workspace data is missing.');
  const channels = requireRecords(source.channels, 'channels', MAX_CHANNELS);
  const messages = requireRecords(source.messages, 'messages', MAX_MESSAGES);
  const tasks = requireRecords(source.tasks, 'tasks', MAX_TASKS);

  if (!channels.length) throw new Error('Backup must contain at least one channel.');
  const channelIds = new Set();
  for (const channel of channels) {
    requireText(channel.id, 'channel ID', 120);
    requireText(channel.name, 'channel name', 120);
    if (channelIds.has(channel.id)) throw new Error('Backup contains duplicate channel IDs.');
    channelIds.add(channel.id);
  }

  const messageIds = new Set();
  for (const message of messages) {
    requireText(message.id, 'message ID', 160);
    if (messageIds.has(message.id)) throw new Error('Backup contains duplicate message IDs.');
    messageIds.add(message.id);
  }
  for (const message of messages) {
    requireText(message.channel, 'message channel', 120);
    requireText(message.text, 'message text');
    if (!channelIds.has(message.channel)) throw new Error('A message refers to a channel that does not exist.');
  }
  for (const message of messages) {
    if (message.parent && !messageIds.has(message.parent)) {
      throw new Error('A thread reply refers to a message that does not exist.');
    }
  }

  for (const task of tasks) {
    requireText(task.id, 'task ID', 160);
    requireText(task.channel, 'task channel', 120);
    requireText(task.text, 'task text');
    if (!channelIds.has(task.channel)) throw new Error('A task refers to a channel that does not exist.');
  }

  const savedMessageIds = source.savedMessageIds === undefined ? [] : source.savedMessageIds;
  if (!Array.isArray(savedMessageIds) || !savedMessageIds.every(id => typeof id === 'string')) {
    throw new Error('Saved message references must be an array of message IDs.');
  }

  return {
    channels,
    messages,
    tasks,
    savedMessageIds: [...new Set(savedMessageIds)].filter(id => messageIds.has(id)),
    theme: source.theme === 'light' ? 'light' : 'dark'
  };
}
