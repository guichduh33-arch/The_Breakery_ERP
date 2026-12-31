-- ADR-079 — valeur neuve du journal de vitrine : pièces fraîches prises en
-- vitrine pour une autre production (Croissant → Croissant Almond).
-- Seule dans sa migration : une valeur d'enum ajoutée ne peut pas servir dans
-- la transaction qui l'ajoute.
ALTER TYPE public.display_movement_type ADD VALUE IF NOT EXISTS 'production_use';
