# Technical launch monitoring
- Contact link uses the confirmed public email only. No form, mail credentials, or visitor-data storage is added.
- Twice-daily GitHub Actions (00:17 and 12:17 UTC) checks the production canonical home, empty search route, robots, sitemap and apex redirect. A failure is retried once after 20 seconds; a persistent failure exits nonzero. It sends no messages itself. Configure Actions notifications to only failed workflows if email alerts are desired. The scheduler is best-effort, not guaranteed continuous availability monitoring.
- No provider quote requests, browser automation, analytics collection, or authenticated endpoints are used. Only fixed public URLs are fetched and response bodies are never logged. HTTP tests do not prove a live quote or actual booking works.
- After deploying this PR, run Public site availability manually from main and inspect the result. Do not treat a transient deployment delay as an outage.
- Legal drafts remain separate (PR #35). No consent or legal release changes in this PR.
- Later: consider separate provider health checks with explicit budget, alert routing, and review Node.js log retention. Do not delete existing logs automatically.
