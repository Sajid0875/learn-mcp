# Sample sales policies

Two policy sets for two demo companies, loaded with `npm run embed`. Each file
is one document: the first `# ` line is its title, and every numbered line is
one rule, stored as one passage with its line number in this file. The search
cites `document line N`, and N is the line you see in your editor.

- `harbor/`: a careful distributor. New-customer discounts up to **10%**.
- `peak/`: a growth-focused distributor. New-customer discounts up to **15%**.

The same question asked by each company must come back with that company's
own rule. `evals/retrieval.json` cites these files by document and line, so if
you edit a file, update the question set too.
