import { runJobs } from "@/lib/jobs";

runJobs()
  .then((log) => {
    console.log(log.join("\n"));
    process.exit(0);
  })
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
