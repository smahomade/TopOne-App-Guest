// Has phone.js do something to the phone. If it can't, the test stops here with
// the reason.
//
//   - runScript:
//       file: phone-ask.js
//       env:
//         DO: notify
//         WITH: '{"name": "3-app-open", "from": "ben@example.com", "chat": "new", "text": "Hello"}'

var answer = json(http.post('http://localhost:54998/' + DO, { body: WITH }).body);

if (!answer.isFine) {
  throw new Error(answer.problem);
}
