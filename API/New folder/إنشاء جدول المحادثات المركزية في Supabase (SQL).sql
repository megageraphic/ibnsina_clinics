create table if not exists public.whatsapp_cs_messages (
  id bigint generated always as identity primary key,
  branch_id text not null,
  branch_name text not null,
  customer_chat_id text not null,
  customer_phone text not null,
  direction text not null check (direction in ('in', 'out')),
  message_text text not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_cs_messages_created_at
  on public.whatsapp_cs_messages (created_at desc);

create index if not exists idx_cs_messages_branch
  on public.whatsapp_cs_messages (branch_id, created_at desc);