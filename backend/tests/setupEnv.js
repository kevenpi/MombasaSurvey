process.env.NODE_ENV = 'test';
process.env.DOTENV_PATH = '/nonexistent/.env'; // app config ignores .env in tests; only the DB host is borrowed (see testDbUrl.js)
process.env.DATABASE_URL = require('./testDbUrl')();
process.env.IDENTITY_PEPPER = 'test-pepper';
process.env.JWT_SECRET = 'test-jwt';
process.env.CAPTCHA_SECRET = 'test-captcha';
process.env.SMS_PROVIDER = 'console';
