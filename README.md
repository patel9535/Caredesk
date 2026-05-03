# Society CareDesk

Society CareDesk is a complaint management web app for a housing society. It lets a secretary manage resident complaints and maintain plumber, electrician, and maintenance worker details.

## Features

- Admin login for protected create, update, and delete actions
- Complaint CRUD: add, view, edit, delete, filter by status
- Service provider CRUD: plumber/electrician/worker details
- Dashboard statistics for live demo
- Local JSON storage for classroom demo
- REST API backend using Node.js
- Docker-ready for IBM Cloud Code Engine, IBM Cloud Foundry, AWS Elastic Beanstalk, or AWS App Runner
- CI/CD starter workflow for GitHub Actions
- Watson Assistant and IBM App ID integration plan

## Run Locally

```powershell
node server.js
```

Open:

```text
http://localhost:3000
```

Demo login:

```text
Email: admin@society.local
Password: admin123
```

Change credentials with environment variables:

```powershell
$env:ADMIN_USERNAME="secretary@example.com"
$env:ADMIN_PASSWORD="strong-password"
$env:TOKEN_SECRET="long-random-secret"
node server.js
```

## API Endpoints

| Method | Endpoint | Purpose |
| --- | --- | --- |
| POST | `/api/auth/login` | Admin login |
| GET | `/api/stats` | Dashboard counters |
| GET | `/api/complaints` | List complaints |
| POST | `/api/complaints` | Create complaint |
| PUT | `/api/complaints/:id` | Update complaint |
| DELETE | `/api/complaints/:id` | Delete complaint |
| GET | `/api/providers` | List workers |
| POST | `/api/providers` | Create worker |
| PUT | `/api/providers/:id` | Update worker |
| DELETE | `/api/providers/:id` | Delete worker |

Mutating endpoints require the `Authorization: Bearer <token>` header returned by login.

## Guideline Mapping

1. Cloud-native development: deploy with Docker on IBM Cloud Code Engine, IBM Cloud Foundry, AWS App Runner, or AWS Elastic Beanstalk.
2. Programming language: Node.js, HTML, CSS, and JavaScript.
3. Database/storage connectivity: current demo uses file storage in `data/store.json`. For production, replace it with IBM Cloudant or AWS DynamoDB.
4. Git and CI/CD: push this folder to GitHub and use `.github/workflows/ci.yml` for automated checks. Add deploy steps after creating IBM/AWS cloud credentials.
5. Watson service: add IBM Watson Assistant web chat to help residents file complaints and find service contacts.
6. Security: local demo uses token login. For IBM Cloud submission, use IBM App ID and validate App ID tokens on the server.
7. Live demonstration: show login, create complaint, update complaint status, add worker, assign worker, delete record, and explain deployment pipeline.

## IBM Cloud Deployment Plan

Recommended services:

- IBM Cloud Code Engine for container hosting
- IBM Cloudant for complaint/provider storage
- IBM App ID for login and token validation
- IBM Watson Assistant for resident help chat
- GitHub repository plus GitHub Actions for CI/CD

High-level steps:

1. Create a GitHub repository and push the project.
2. Create IBM Cloudant service and replace JSON storage with Cloudant document calls.
3. Create IBM App ID service and configure a web app.
4. Create Watson Assistant and copy the web chat integration values into `public/app.js`.
5. Build and deploy the Docker image to IBM Cloud Code Engine.
6. Store secrets such as `TOKEN_SECRET`, Cloudant URL, API key, and App ID values as cloud environment variables.

## AWS Alternative

Use AWS App Runner or Elastic Beanstalk for hosting, DynamoDB for storage, Cognito for authentication, and GitHub Actions for CI/CD.

## Watson Assistant Integration

Create a Watson Assistant with intents such as:

- `#file_complaint`
- `#check_status`
- `#find_plumber`
- `#find_electrician`
- `#emergency_contact`

Then paste your web chat settings into `public/app.js`:

```js
window.watsonAssistantChatOptions = {
  integrationID: "your-integration-id",
  region: "your-region",
  serviceInstanceID: "your-service-instance-id",
  onLoad: (instance) => instance.render()
};
```

Add the Watson script tag from IBM Cloud documentation below `app.js` in `public/index.html`.
