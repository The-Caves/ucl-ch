-- The anon role can invoke only the five scoped token-validation helpers; schema usage grants no table or function privilege. Public wrappers remain security invoker.
grant usage on schema app_private to anon;
