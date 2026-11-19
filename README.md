# Kani's Studio Backend

## Setup

1. Install Node.js (LTS recommended).
2. Open this folder in VS Code.
3. Run `npm install`.
4. Copy `.env.example` to `.env`.
5. Add your MongoDB Atlas connection string and a strong JWT secret to `.env`.
6. Run `npm run dev`.

## Local endpoints

- `GET http://localhost:5000/`
- `GET http://localhost:5000/api/v1/health`

## Important

- Never commit `.env` or share your MongoDB credentials.
- In MongoDB Atlas, create a dedicated database user and allow your development IP address.
- The database `kanis_studio` will be created by MongoDB when the first document is inserted.
