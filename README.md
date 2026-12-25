# 🩸 BloodBridge — Backend API

BloodBridge Backend is a REST API server for a full-stack blood donation management platform. It handles authentication, user management, blood donation requests, donor search, funding, payment integration, and AI chatbot services.

## 🌐 Live API

- **Backend API:** https://blood-donation-system-server.vercel.app
- **Frontend:** https://blood-donation-system-client.vercel.app
- **Frontend Repository:** https://github.com/joy1290/blood-donation-system-client

## ✨ Features

- RESTful API using Express.js
- MongoDB database integration
- User authentication
- Role-based authorization
- Donor profile management
- Public donor search
- Blood donation request management
- Donation status tracking
- Admin user management
- Volunteer request management
- Funding records management
- SSLCommerz payment integration
- Google Gemini AI chatbot integration
- CORS configuration
- Vercel serverless deployment

## 🛠️ Technology Stack

- Node.js
- Express.js
- MongoDB
- Better Auth
- JSON Web Token (JWT)
- bcryptjs
- dotenv
- CORS
- SSLCommerz
- Google Gemini API
- Vercel

## 📁 Project Structure

```text
blood-donation-system-server/
├── api/
│   └── index.js
├── server.js
├── vercel.json
├── package.json
└── README.md
```

## ⚙️ Installation

### 1. Clone the Repository

```bash
git clone https://github.com/joy1290/blood-donation-system-server.git
cd blood-donation-system-server
```

### 2. Install Dependencies

```bash
npm install
```

### 3. Configure Environment Variables

Create a `.env` file in the project root.

```env
PORT=5000

MONGODB_URI=your_mongodb_connection_string
DB_NAME=your_database_name

BETTER_AUTH_SECRET=your_auth_secret
BETTER_AUTH_URL=http://localhost:5000

SSLCommerz_STORE_ID=your_store_id
SSLCommerz_STORE_PASSWORD=your_store_password

GEMINI_API_KEY=your_gemini_api_key
```

Use the exact variable names required by your backend code and configure valid credentials.

### 4. Start Development Server

```bash
npm run dev
```

Backend will run at:

http://localhost:5000

### 5. Production Start

```bash
npm start
```

## 🔗 API Endpoints

### Donor Search

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/donors` | Search active donors |

Example:

```text
/api/donors?bloodGroup=A+&district=Gazipur&upazila=Kapasia
```

Supported query parameters:
- `bloodGroup`
- `district`
- `upazila`

### Funding

| Method | Endpoint | Description |
|---|---|---|
| POST | `/api/funding/init` | Initialize funding payment |
| GET | `/api/funding` | Retrieve funding records |
| GET | `/api/funding/total` | Retrieve total funding |

Funding endpoints require appropriate authentication and authorization.

## 🔐 Security

- Authentication-based access control
- Role-based authorization
- Protected administrative endpoints
- Environment-based secret configuration
- Restricted funding data access

## 🚀 Deployment

The backend is deployed on Vercel.

Live API:

https://blood-donation-system-server.vercel.app

Deployment configuration:
- `api/index.js` — Vercel API entry point
- `server.js` — Express backend
- `vercel.json` — Vercel routing configuration
- MongoDB Atlas — Cloud database

Configure the necessary environment variables in Vercel Project Settings before deployment.

## 👨‍💻 Developer

**Joy Gopal Dhar**

- GitHub: https://github.com/joy1290
- Portfolio: https://my-portfolio-kappa-one-68.vercel.app/

## 🩸 BloodBridge

Every Drop Matters. Give Blood. Give Life.
