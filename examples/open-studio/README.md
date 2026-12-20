# Can everyone come to Open Studio?

Two notes set different limits for a fictional workshop. Use them to check whether a model notices both limits and distinguishes a confirmed booking from a possible one.

## Try it without a model

[Download the project](https://github.com/NewWorldSolution/local-ai-mac/archive/refs/heads/main.zip), extract it and open `examples/open-studio/index.html` in a browser. GitHub displays the source when you click an HTML file. The extracted file works on its own.

Move the slider and confirm the third host. What happens when 65 people ask for a place? This is a reference calculator. It uses fixed rules, makes no model calls and saves nothing.

## Ask your own model

1. Set up [Local AI Desk](../../README.md#run-local-ai-desk) and choose a local chat model.
2. Start a fresh chat. Choose **+ → Attach files** and select **only** [room.md](room.md) and [hosts.md](hosts.md). The other files here contain answers.
3. In **Library**, search for `guests` and click **Use passage** for each note. Send this prompt.

> We received 48 requests for Friday’s Open Studio. Using only the two notes, how many places can we confirm now, how many people should wait, and what would change if the third host accepted? Show the arithmetic, cite both notes and tell me what still needs confirmation.

<details>
<summary>Check the answer and the evidence</summary>

- The [room booking](room.md) gives 60 guest seats. Hosts sit separately.
- The [rota](hosts.md) gives 2 confirmed hosts × 20 guests = 40 places. The invitation alone adds no capacity.
- We can confirm **40** and put **8** on the waiting list. Ask whether the third host has accepted.
- With a third confirmed host, both limits are 60. All 48 can attend. With 65 requests, 5 would still have to wait.

Check that each citation actually supports the statement next to it. A correct number alone can hide a wrong assumption.
</details>

## Compare a second answer

Use **Compare** with the same question and the full text of both notes in the prompt. Each side starts fresh. Try two local models or different settings for one model. Look for an answer that explains precisely why an invitation cannot be counted yet.
