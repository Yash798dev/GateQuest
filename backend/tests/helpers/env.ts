// Runs before every test file: point the app at the throwaway test database and set safe test config.
process.env.NODE_ENV = 'test';
if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://invalid:invalid@127.0.0.1:1/none';
process.env.JWT_SECRET = 'test-jwt-secret-that-is-long-enough-0123456789';
process.env.ADMIN_EMAIL = 'admin@test.local';
process.env.OPENAI_API_KEY = '';
process.env.YOUTUBE_API_KEY = '';
process.env.GEMINI_API_KEY = '';
process.env.RAZORPAY_KEY_ID = 'rzp_test_unitkey';
process.env.RAZORPAY_KEY_SECRET = 'unit_test_key_secret';
process.env.RAZORPAY_WEBHOOK_SECRET = 'unit_test_webhook_secret';
process.env.RATE_LIMIT_MAX_REQUESTS = '100000';
