import { I18n } from '@iobroker/gui-components';
import { Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle } from '@mui/material';
import React from 'react';

/** Welcher der beiden Zusatz-Zweige gerade abgeschaltet wird. */
export type OptionalBranch = 'detail' | 'nspanel';

interface RemoveDataPointsDialogProps {
    /** Der abgeschaltete Zweig, oder `null`, solange der Dialog zu bleibt. */
    branch: OptionalBranch | null;
    /** Antwort des Nutzers: true = entfernen, false = behalten. */
    onClose: (remove: boolean) => void;
}

/**
 * Rückfrage beim Ausschalten eines Zusatz-Zweigs.
 *
 * Der Adapter entfernt die Datenpunkte nur, wenn der Nutzer hier zustimmt. Das ist bewusst eine
 * Frage und keine Meldung: An einem Datenpunkt können Aufzeichnungen (history), Raum- und
 * Gewerkszuordnungen, Aliase und Verweise aus Skripten oder Visualisierungen hängen, und die sind
 * nach dem Löschen unwiederbringlich weg.
 *
 * @param props Eigenschaften des Dialogs.
 * @param props.branch Der abgeschaltete Zweig, oder `null`, solange der Dialog zu bleibt.
 * @param props.onClose Antwort des Nutzers: true = entfernen, false = behalten.
 * @returns Der Dialog.
 */
const RemoveDataPointsDialog: React.FC<RemoveDataPointsDialogProps> = ({ branch, onClose }) => (
    <Dialog
        open={branch !== null}
        onClose={() => onClose(false)}
    >
        <DialogTitle>{I18n.t('remove_datapoints_title')}</DialogTitle>
        <DialogContent>
            <DialogContentText>
                {branch === 'nspanel' ? I18n.t('remove_datapoints_nspanel') : I18n.t('remove_datapoints_detail')}
            </DialogContentText>
            <DialogContentText sx={{ mt: 2 }}>{I18n.t('remove_datapoints_warning')}</DialogContentText>
        </DialogContent>
        <DialogActions>
            <Button onClick={() => onClose(false)}>{I18n.t('remove_datapoints_keep')}</Button>
            <Button
                onClick={() => onClose(true)}
                color="error"
                variant="contained"
            >
                {I18n.t('remove_datapoints_remove')}
            </Button>
        </DialogActions>
    </Dialog>
);

export default RemoveDataPointsDialog;
