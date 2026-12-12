import { ApiKey } from './db.js';
import { decrypt, safeEqual } from './crypto.js';

const PERMISSIONS = {
  admin: ['upload', 'read'],
  upload: ['upload'],
  read: ['read'],
};

export function requireApiKey(permission) {
  return async (req, res, next) => {
    const apiKey = req.headers['x-api-key'];
    const apiSecret = req.headers['x-api-secret'];

    if (!apiKey || !apiSecret) {
      return res.status(401).json({ error: 'Send X-Api-Key and X-Api-Secret headers' });
    }

    const key = await ApiKey.findOne({ apiKey });
    if (!key || key.status !== 'active') {
      return res.status(401).json({ error: 'Invalid API key or secret' });
    }

    if (!safeEqual(apiSecret, decrypt(key.secretEncrypted))) {
      return res.status(401).json({ error: 'Invalid API key or secret' });
    }

    if (req.params.cloud && req.params.cloud !== key.cloudName) {
      return res.status(403).json({ error: 'This key does not belong to that cloud' });
    }

    if (!PERMISSIONS[key.role].includes(permission)) {
      return res.status(403).json({ error: `A "${key.role}" key cannot do "${permission}"` });
    }

    req.cloudName = key.cloudName;
    ApiKey.updateOne({ _id: key._id }, { lastUsedAt: new Date() }).catch(() => {});

    next();
  };
}