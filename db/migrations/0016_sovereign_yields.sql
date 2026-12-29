-- 0016 : taux souverains de référence (US, FR, DE, IT, ES ; 2, 5, 7, 10, 30 ans) pour le panneau « Sovereign yields » du Desk.
-- Une ligne = un taux tel que reçu. Rien n'est modifié ni effacé : un chiffre différent reçu plus tard est une nouvelle ligne.
-- L'interpolation entre maturités n'est jamais stockée : elle est calculée à l'affichage.

CREATE TABLE obs.sovereign_yield (
  country        text        NOT NULL CHECK (country IN ('US', 'FR', 'DE', 'IT', 'ES')),
  maturity_years smallint    NOT NULL CHECK (maturity_years IN (2, 5, 7, 10, 30)),
  day            date        NOT NULL,
  yield_pct      numeric     NOT NULL CHECK (yield_pct BETWEEN -10 AND 50),
  received_at    timestamptz NOT NULL DEFAULT now(),
  source         text        NOT NULL DEFAULT 'Bonds API',
  PRIMARY KEY (country, maturity_years, day, received_at)
);

COMMENT ON TABLE obs.sovereign_yield IS 'Taux souverains de référence en clôture journalière, tels que reçus de Bonds API. Ajout seul : une valeur corrigée par le fournisseur est une nouvelle ligne. Droits de réutilisation à vérifier.';
COMMENT ON COLUMN obs.sovereign_yield.country IS 'Émetteur souverain : US, FR, DE, IT ou ES.';
COMMENT ON COLUMN obs.sovereign_yield.maturity_years IS 'Maturité de référence en années : 2, 5, 7, 10 ou 30.';
COMMENT ON COLUMN obs.sovereign_yield.day IS 'Jour de clôture indiqué par le fournisseur. Un jour absent reste absent.';
COMMENT ON COLUMN obs.sovereign_yield.yield_pct IS 'Taux en % par an, sans conversion ni arrondi.';
COMMENT ON COLUMN obs.sovereign_yield.received_at IS 'Instant où nous avons reçu cette valeur. Ce n''est pas l''heure de publication, que le fournisseur ne donne pas.';
COMMENT ON COLUMN obs.sovereign_yield.source IS 'Fournisseur de la valeur.';

CREATE TRIGGER no_change BEFORE UPDATE OR DELETE ON obs.sovereign_yield
  FOR EACH ROW EXECUTE FUNCTION obs.block_change();

CREATE TRIGGER no_truncate BEFORE TRUNCATE ON obs.sovereign_yield
  FOR EACH STATEMENT EXECUTE FUNCTION obs.block_change();

CREATE VIEW agent.sovereign_yields AS
SELECT DISTINCT ON (country, maturity_years, day) country, maturity_years, day, yield_pct, received_at, source
FROM obs.sovereign_yield
ORDER BY country, maturity_years, day, received_at DESC;
COMMENT ON VIEW agent.sovereign_yields IS 'Dernière valeur reçue de chaque taux souverain, par pays, maturité et jour. Taux observés uniquement, aucune interpolation. Affichage du Desk : ces taux ne sont pas encore au catalogue.';
COMMENT ON COLUMN agent.sovereign_yields.country IS 'Émetteur souverain : US, FR, DE, IT ou ES.';
COMMENT ON COLUMN agent.sovereign_yields.maturity_years IS 'Maturité de référence en années.';
COMMENT ON COLUMN agent.sovereign_yields.day IS 'Jour de clôture indiqué par le fournisseur.';
COMMENT ON COLUMN agent.sovereign_yields.yield_pct IS 'Taux en % par an.';
COMMENT ON COLUMN agent.sovereign_yields.received_at IS 'Instant où nous avons reçu cette valeur.';
COMMENT ON COLUMN agent.sovereign_yields.source IS 'Fournisseur de la valeur.';

GRANT SELECT ON agent.sovereign_yields TO macro_agent_ro;
REVOKE SELECT ON obs.sovereign_yield FROM macro_agent_ro;  -- l'agent et le site lisent la vue
