// Asks the pretend server to do or check something. FOR_TESTS, at the end of
// pretend-server.js, lists what it can do. If the answer is no, the test stops
// here with the server's reason.
//
//   - runScript:
//       file: ../steps/ask.js
//       env:
//         DO: expect
//         WITH: '{"table": "messages", "of": "cara@example.com", "count": 1}'

var answer = json(http.post('http://localhost:54999/t/' + DO, { body: WITH }).body);

if (!answer.isFine) {
  throw new Error(answer.problem);
}

if (answer.url) {
  output.url = answer.url;
}

if (answer.days) {
  output.days = answer.days;
}
