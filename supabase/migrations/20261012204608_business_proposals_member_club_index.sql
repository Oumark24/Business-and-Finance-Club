-- Cover the member/club composite foreign key used by proposal ownership.
CREATE INDEX business_proposals_member_club_idx
  ON public.business_proposals (member_id, club_id);
