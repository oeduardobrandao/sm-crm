import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { groupHubsByWorkspace, hubPathOf } from '../../lib/accountHubs';
import type { HubAccountHub, HubAccountHubs } from '../../types';

export { hubPathOf };

const ROW_CLASS =
  'flex items-center justify-between gap-3 min-h-[56px] box-border px-4 py-3 rounded-xl border hub-border hub-bg-card';

function Initial({ hub }: { hub: HubAccountHub }) {
  return (
    <span
      aria-hidden="true"
      className="w-10 h-10 shrink-0 rounded-[10px] flex items-center justify-center font-display text-[18px] font-semibold hub-btn-primary"
    >
      {hub.client_name.trim().charAt(0).toUpperCase()}
    </span>
  );
}

function HubRow({ hub }: { hub: HubAccountHub }) {
  const { t } = useTranslation();
  const path = hubPathOf(hub);
  const body = (
    <>
      <span className="flex items-center gap-3 min-w-0">
        <Initial hub={hub} />
        <span className="flex flex-col min-w-0">
          <span className="font-medium hub-txt break-words">{hub.client_name}</span>
          {path === null && (
            <span className="text-[13px] hub-tx2">
              {t(
                hub.state === 'paused' ? 'hub.account.hubs.paused' : 'hub.account.hubs.unavailable',
              )}
            </span>
          )}
        </span>
      </span>
      {hub.role === 'staff' && (
        <span className="shrink-0 rounded-full border hub-border px-2 py-0.5 text-[12px] font-medium hub-tx2">
          {t('hub.account.hubs.staffTag')}
        </span>
      )}
    </>
  );
  return (
    <li>
      {path ? (
        <Link to={path} className={`${ROW_CLASS} no-underline hub-txt`}>
          {body}
        </Link>
      ) : (
        <div className={`${ROW_CLASS} opacity-70`}>{body}</div>
      )}
    </li>
  );
}

export function HubsList({ data }: { data: HubAccountHubs }) {
  const { t } = useTranslation();
  if (data.hubs.length === 0) {
    return <p className="m-0 text-center hub-tx2">{t('hub.account.hubs.empty')}</p>;
  }
  const groups = groupHubsByWorkspace(data.hubs);
  const showHeadings = groups.length > 1;
  return (
    <div className="flex flex-col gap-6">
      {groups.map(({ key, name, hubs }) => (
        <section key={key} className="flex flex-col gap-3">
          {showHeadings && (
            <h2 className="m-0 text-[14px] font-semibold uppercase tracking-wide hub-tx2">
              {name}
            </h2>
          )}
          <ul className="m-0 p-0 list-none flex flex-col gap-2">
            {hubs.map((hub) => (
              <HubRow key={`${key}:${hub.cliente_id}`} hub={hub} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
