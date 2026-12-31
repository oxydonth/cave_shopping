import { useId, useState, type FormEvent } from 'react';
import { t } from '../../i18n/index.ts';
import { Button, Field, Sheet } from '../base/index.ts';

/** Stays open: several things are typed one after the other. */
export function AddSheet({
  open,
  onAdd,
  onClose,
}: {
  open: boolean;
  /** `false`: not stored. */
  onAdd: (text: string) => Promise<boolean>;
  onClose: () => void;
}) {
  const [text, setText] = useState('');
  const form = useId();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const typed = text.trim();
    if (!typed) return;
    setText('');
    // Nobody types the same twice because it was not stored.
    void onAdd(typed).then((stored) => {
      if (!stored) setText((now) => now || typed);
    });
  };
  return (
    <Sheet
      open={open}
      title={t('ui.list.addTitle')}
      onClose={onClose}
      footer={
        <Button variant="main" type="submit" form={form} disabled={!text.trim()}>
          {t('ui.list.addSubmit')}
        </Button>
      }
    >
      <form id={form} onSubmit={submit}>
        <Field
          label={t('ui.list.addField')}
          value={text}
          onChange={setText}
          autoFocus
          autoComplete="off"
          autoCapitalize="sentences"
          enterKeyHint="enter"
          dir="auto"
          maxLength={200}
        />
      </form>
    </Sheet>
  );
}
