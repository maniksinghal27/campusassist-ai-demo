# CampusAssist AI

[Open the interactive prototype](https://maniksinghal27.github.io/campusassist-ai-demo/).

CampusAssist AI routes student requests to campus offices and answers deadline questions from approved sample notices.

The online demo saves tickets in your browser. To share tickets across browsers on the same computer, run the SQLite version locally.

## Run locally

With Node.js 24 installed, run `npm start` and open [http://127.0.0.1:8080](http://127.0.0.1:8080).

- `npm test` checks ticket storage and routing.
- `npm run evaluate` compares the classifier with keyword rules on 60 synthetic questions.
- `npm run load` tests the local API using temporary databases.

## Contributors

- [Sudiksha Kathuria](https://github.com/sudiksha-kathuria)
- [Vian Mangal](https://github.com/vianmangal)
