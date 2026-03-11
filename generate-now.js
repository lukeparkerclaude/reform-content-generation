// Run the engine manually from command line
// Usage: node generate-now.js
require("dotenv").config();
const { runEngine } = require("./engine");

console.log("Manually triggering content engine...\n");
runEngine()
  .then((result) => {
    console.log("\nResult:", result);
    process.exit(0);
  })
  .catch((err) => {
    console.error("Fatal error:", err);
    process.exit(1);
  });
