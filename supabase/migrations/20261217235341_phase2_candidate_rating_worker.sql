-- Isolated staging worker: one queued tournament per minute, no public credentials or rating publication.
create extension if not exists pg_cron;
select cron.schedule('ucl-staging-rating-candidate-worker','* * * * *', $$select app_private.process_rating_candidate()$$);
