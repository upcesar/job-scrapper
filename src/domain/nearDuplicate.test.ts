import { test } from "node:test";
import assert from "node:assert/strict";
import { isNearDuplicate } from "./nearDuplicate.js";

const job =
  "We are hiring a Senior Full Stack .NET Developer for a long term contract opportunity. " +
  "Location is remote across the United States with occasional travel to the client office. " +
  "Technical requirements: eight or more years of experience designing and building enterprise " +
  "applications with C#, ASP.NET Core, Entity Framework and SQL Server, plus strong front end " +
  "skills in Angular or React. Experience with Azure DevOps pipelines and microservices is a plus. " +
  "Please send your resume and expected hourly rate if you are interested in this role.";

test("same job with one word changed is a duplicate", () => {
  assert.equal(isNearDuplicate(job, job.replace("long term contract", "contract")), true);
});

test("a reshare with an extra line at the top is a duplicate", () => {
  assert.equal(isNearDuplicate(job, `Sharing for my network. Email: jobs@example.com\n\n${job}`), true);
});

test("styled Unicode text matches plain text", () => {
  const styled = job.replace("We are hiring", "𝐖𝐞 𝐚𝐫𝐞 𝐡𝐢𝐫𝐢𝐧𝐠");
  assert.equal(isNearDuplicate(job, styled), true);
});

test("different jobs that share a skills list are not duplicates", () => {
  const skills =
    "Technical skills: Angular, C#, .NET Core, ASP.NET Web API, microservices, REST APIs, SQL Server, " +
    "MongoDB, RabbitMQ, Redis, AWS, Azure, Docker and Kubernetes.";
  const onsite = `Role: .NET Full Stack Developer, long term contract, onsite in Union, New Jersey, locals only. ${skills} Send resumes to the recruiter today.`;
  const remote = `We are hiring a Full Stack .NET Developer, fully remote, full time contract paying four thousand dollars a month. ${skills} Apply through our careers page.`;

  assert.equal(isNearDuplicate(onsite, remote), false);
});

test("the same article promoted with a different hook is not a duplicate", () => {
  const rest =
    "Explore how notices, instructions, records and claims can operate as one coordinated remote contract administration system. Read the full article on our blog.";
  const first = `Who is connecting the site programme, correspondence and commercial records on your project? ${rest}`;
  const second = `Reactive administration or structured control, which one describes your current project best? ${rest}`;

  assert.equal(isNearDuplicate(first, second), false);
});

test("short texts are never near-duplicates", () => {
  const short = "Hiring a remote .NET developer, contract, apply now";
  assert.equal(isNearDuplicate(short, `${short}!`), false);
});

test("unrelated posts are not duplicates", () => {
  assert.equal(isNearDuplicate(job, job.split(" ").reverse().join(" ")), false);
});
