-- Verification query (spec 006): the job-offer rule written in plain SQL.
-- It was mined from the 130 labelled posts and is the independent reference for the domain rule
-- in src/domain/jobOfferRules.ts. Both must keep finding the same posts.
--
-- Run it with:  npm run sql -- sql/job-offers.sql data/labelled-posts.db
-- On the labelled snapshot it should return the 91 labelled offers, the same rows as
-- SELECT id FROM posts WHERE is_job_offer = 1.
--
-- Known limits compared with the domain rule: GLOB has no word boundaries, and SQLite can't
-- read styled Unicode text (𝐇𝐢𝐫𝐢𝐧𝐠). If the two ever disagree, trust the domain rule.
--
-- Matching is on lower(body) with GLOB, so * is "anything" and [0-9] is a digit.
-- A post is a job offer when it has a hiring or contract-type signal,
-- plus at least one more category, and no exclusion phrase.
-- Salary is optional and only reported.
WITH dictionary(category, pattern) AS (VALUES
  -- Hiring: the post offers a role
  ('hiring', '*hiring*'), ('hiring', '*job title*'), ('hiring', '*job role*'),
  ('hiring', '*role:*'), ('hiring', '*role :*'), ('hiring', '*position:*'), ('hiring', '*position :*'),
  ('hiring', '*opening*'), ('hiring', '*urgent requirement*'), ('hiring', '*job type*'),
  ('hiring', '*employment type*'), ('hiring', '*interested candidates*'), ('hiring', '*resume*'),
  ('hiring', '*contract available*'), ('hiring', '*looking for a*developer*'), ('hiring', '*looking for an*developer*'),
  -- Work mode: where the work happens
  ('work_mode', '*remote*'), ('work_mode', '*hybrid*'), ('work_mode', '*onsite*'), ('work_mode', '*on-site*'),
  ('work_mode', '*on site*'), ('work_mode', '*work mode*'), ('work_mode', '*work from home*'),
  ('work_mode', '*wfh*'), ('work_mode', '*in office*'), ('work_mode', '*in-office*'),
  ('work_mode', '*offshore*'), ('work_mode', '*location:*'), ('work_mode', '*location :*'),
  -- Salary (optional): rates and amounts
  ('salary', '*salary*'), ('salary', '*compensation*'), ('salary', '*pay rate*'), ('salary', '*rate:*'),
  ('salary', '*/hr*'), ('salary', '*/hour*'), ('salary', '*per hour*'), ('salary', '*hourly*'),
  ('salary', '*$[0-9]*'), ('salary', '*£[0-9]*'), ('salary', '*€[0-9]*'), ('salary', '*usd [0-9]*'),
  ('salary', '*[0-9] lpa*'), ('salary', '*[0-9]lpa*'), ('salary', '*per month*'), ('salary', '*per day*'),
  ('salary', '*day rate*'),
  -- Contract type: how the role is engaged (never the bare word "contract", which legal posts use)
  ('contract', '*c2c*'), ('contract', '*corp to corp*'), ('contract', '*w2*'), ('contract', '*w-2*'),
  ('contract', '*1099*'), ('contract', '*b2b*'), ('contract', '*freelance*'), ('contract', '*contractor*'),
  ('contract', '*ir35*'), ('contract', '*month contract*'), ('contract', '*months contract*'),
  ('contract', '*long term contract*'), ('contract', '*long-term contract*'), ('contract', '*contract to hire*'),
  ('contract', '*contract-to-hire*'), ('contract', '*contract role*'), ('contract', '*contract position*'),
  ('contract', '*contract opportunit*'), ('contract', '*#contract[^a-z]*'), ('contract', '*#contract'), ('contract', '*#contractjob*'), ('contract', '*type: contract*'),
  ('contract', '*type : contract*'),
  -- E-mail: an address to apply to
  ('email', '*[a-z0-9]@[a-z0-9]*.[a-z][a-z]*'),
  -- Key skills & requirements
  ('skills', '*required skills*'), ('skills', '*key skills*'), ('skills', '*skills required*'),
  ('skills', '*technical skills*'), ('skills', '*skills:*'), ('skills', '*must have*'), ('skills', '*must-have*'),
  ('skills', '*mandatory*'), ('skills', '*requirements*'), ('skills', '*years of experience*'),
  ('skills', '*+ years*'), ('skills', '*+years*'), ('skills', '*+ yrs*'), ('skills', '*+yrs*'),
  ('skills', '*experience:*'), ('skills', '*experience :*'), ('skills', '*nice to have*'),
  ('skills', '*good to have*'), ('skills', '*qualifications*'), ('skills', '*responsibilities*'),
  ('skills', '*tech stack*'),
  -- Exclude: phrases from pitches and advice that reuse job vocabulary
  ('exclude', '*partnership*'), ('exclude', '*hiring manager*'), ('exclude', '*i offer*'),
  ('exclude', '*bench resources*'),
  -- Exclude: candidates advertising themselves (spec 006, amended 2026-11-25)
  ('exclude', '*not a hiring post*'), ('exclude', '*not for bench sales*'),
  ('exclude', '*i''m open to new*'), ('exclude', '*i’m open to new*'), ('exclude', '*i am open to new*'),
  ('exclude', '*i''m open to work*'), ('exclude', '*i’m #opentowork*'), ('exclude', '*i am open to work*'),
  ('exclude', '*i''m looking for my*'), ('exclude', '*i’m looking for my*'), ('exclude', '*i am looking for my*'),
  ('exclude', '*my next role*'), ('exclude', '*my next opportunity*'), ('exclude', '*my next position*'),
  ('exclude', '*i can start*'), ('exclude', '*what i bring*'), ('exclude', '*what do i bring*'),
  ('exclude', '*recruiter network*'),
  -- The domain rule anchors these two to the start of the post; GLOB can't, so the SQL matches them anywhere.
  ('exclude', '*open to work |*'), ('exclude', '*open to remote contract work*')
),
matched AS (
  SELECT DISTINCT p.id AS post_id, d.category
  FROM posts p
  JOIN dictionary d ON lower(p.body) GLOB d.pattern
)
SELECT p.id,
       p.author_name,
       date(p.posted_at) AS posted,
       (SELECT group_concat(m.category, ', ') FROM matched m WHERE m.post_id = p.id) AS categories,
       EXISTS (SELECT 1 FROM matched m WHERE m.post_id = p.id AND m.category = 'salary') AS has_salary,
       substr(replace(p.body, char(10), ' '), 1, 90) AS preview
FROM posts p
WHERE p.id IN (SELECT post_id FROM matched WHERE category IN ('hiring', 'contract'))
  AND (SELECT count(*) FROM matched m WHERE m.post_id = p.id AND m.category NOT IN ('salary', 'exclude')) >= 2
  AND p.id NOT IN (SELECT post_id FROM matched WHERE category = 'exclude')
ORDER BY p.posted_at DESC;
