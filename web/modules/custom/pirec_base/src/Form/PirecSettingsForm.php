<?php

namespace Drupal\pirec_base\Form;

use Drupal\Core\Form\ConfigFormBase;
use Drupal\Core\Form\FormStateInterface;

/**
 * Formulario de configuración de factores de cálculo PIREC.
 *
 * Permite al administrador ajustar los factores de CO2 y ahorro
 * sin necesidad de modificar el código fuente.
 */
class PirecSettingsForm extends ConfigFormBase
{

    /**
     * {@inheritdoc}
     */
    public function getFormId()
    {
        return 'pirec_base_settings_form';
    }

    /**
     * {@inheritdoc}
     */
    protected function getEditableConfigNames()
    {
        return ['pirec_base.settings'];
    }

    /**
     * {@inheritdoc}
     */
    public function buildForm(array $form, FormStateInterface $form_state)
    {
        $config = $this->config('pirec_base.settings');

        $form['factores'] = [
            '#type'  => 'fieldset',
            '#title' => $this->t('Factores de cálculo para transacciones'),
        ];

        // Factor CO2: cuántos kg de CO2 se evitan por cada kg de material reciclado.
        $form['factores']['factor_co2'] = [
            '#type'          => 'number',
            '#title'         => $this->t('Factor CO2 (kg CO2 / kg material)'),
            '#description'   => $this->t('Kilogramos de CO2 evitados por cada kilogramo de material reciclado. Valor de referencia para HDPE: 0.5'),
            '#default_value' => $config->get('factor_co2') ?: 0.5,
            '#step'          => 0.01,
            '#min'           => 0,
            '#required'      => TRUE,
        ];

        // Factor ahorro: costo promedio de disposición final en Bogotá (COP/kg).
        $form['factores']['factor_ahorro'] = [
            '#type'          => 'number',
            '#title'         => $this->t('Factor ahorro (COP / kg material)'),
            '#description'   => $this->t('Costo promedio de disposición final en Bogotá por kilogramo. Valor de referencia: $2.400 COP/kg'),
            '#default_value' => $config->get('factor_ahorro') ?: 2400,
            '#step'          => 1,
            '#min'           => 0,
            '#required'      => TRUE,
        ];

        return parent::buildForm($form, $form_state);
    }

    /**
     * {@inheritdoc}
     */
    public function submitForm(array &$form, FormStateInterface $form_state)
    {
        $this->config('pirec_base.settings')
            ->set('factor_co2',    $form_state->getValue('factor_co2'))
            ->set('factor_ahorro', $form_state->getValue('factor_ahorro'))
            ->save();

        parent::submitForm($form, $form_state);
    }
}
