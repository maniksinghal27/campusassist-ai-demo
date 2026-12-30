# CampusAssist AI

[Open the interactive prototype](https://campusassist.vian1.tech/).

CampusAssist AI routes student requests to campus offices and answers deadline questions from approved sample notices.

The online demo uses AWS Lambda and DynamoDB. Each browser has its own demo workspace. Campus data expires seven days after the last change. Use sample data only.

The local version uses SQLite and shares tickets across browsers on the same computer. Load test results are from the local API.

## Run locally

With Node.js 24 installed, run `npm start` and open [http://127.0.0.1:8080](http://127.0.0.1:8080).

- `npm test` checks ticket storage and routing.
- `npm run evaluate` compares the classifier with keyword rules on 60 synthetic questions.
- `npm run load` tests the local API using temporary databases.

## Contributors

- [Sudiksha Kathuria](https://github.com/sudiksha-kathuria)
- [Vian Mangal](https://github.com/vianmangal)
- [Manik Singhal](https://github.com/maniksinghal27)
