import { AbstractControl } from '@angular/forms';
import { ConfigOption, FormlyExtension, FormlyFieldConfig, provideFormlyCore, withFormlyFieldExpression } from '@ngx-formly/core';
import { v4 as uuid } from 'uuid';
import {
  ORIGIN_REGEX,
  ORIGIN_WILDCARD_REGEX,
  PLUGIN_REGEX,
  QUALIFIED_TAG_REGEX,
  QUALIFIED_USER_REGEX,
  QUERY_REGEX,
  SELECTOR_REGEX,
  TAG_ORIGIN_SELECTOR_REGEX,
  TAG_REGEX,
  URI_REGEX,
  USER_REGEX
} from '../util/format';
import { isPosition } from '../util/geo';
import { FormlyFieldBbox } from './bbox.type';
import { FormlyFieldBookmarkInput } from './bookmark.type';
import { FormlyFieldCheckbox } from './checkbox.type';
import { FormlyFieldChildPlugin } from './child-plugin.type';
import { FormlyFieldCode } from './code.type';
import { FormlyFieldConfigs, validConfigs } from './configs.type';
import { FormlyFieldDuration } from './duration.type';
import { FormlyFieldEditor } from './editor.type';
import { FormlyFieldFilters } from './filters.type';
import { FormlyWrapperFormField } from './form-field.wrapper';
import { FormlyWrapperFormGroup } from './form-group.wrapper';
import { formlyType } from './formly.type';
import { FormlyFieldGeoStyle } from './geo-style.type';
import { FormlyFieldGeometries } from './geometries.type';
import { FormlyFieldInput } from './input.type';
import { ListTypeComponent } from './list.type';
import { FormlyFieldLocation } from './location.type';
import { FormlyFieldModmail } from './modmail.type';
import { FormlyFieldMultiCheckbox } from './multicheckbox.type';
import { FormlyFieldQueryInput } from './query.type';
import { FormlyFieldRadio } from './radio.type';
import { FormlyFieldRange } from './range.type';
import { FormlyFieldRefInput } from './ref.type';
import { FormlyFieldSelect } from './select.type';
import { FormlyFieldSorts } from './sorts.type';
import { matchesInputTag, parseInputTag } from '../util/input-tag';
import { FormlyFieldStencil } from './stencil.type';
import { FormlyFieldTagInput } from './tag.type';
import { FormlyFieldTextArea } from './textarea.type';
import { FormlyFieldTheme, FormlyFieldThemes } from './theme.type';
import { FormlyFieldMap } from './map.type';
import { FormlyFieldUserMap } from './user-map.type';

export class IdPrefixExtension implements FormlyExtension {
  prePopulate(field: FormlyFieldConfig) {
    if (field.key && !field.id) {
      field.id = `formly-${uuid()}-${field.key}`;
    }
    if (field.key && !field.name) {
      field.name = field.key as string;
    }
    // Recurse for nested fields
    field.fieldGroup?.forEach(f => this.prePopulate(f));
    if (field.fieldArray) {
      this.prePopulate(field.fieldArray as FormlyFieldConfig);
    }
  }
}

/**
 * Start a range at its minimum, so a range with a minimum above zero
 * doesn't start out of range.
 */
export class RangeDefaultExtension implements FormlyExtension {
  prePopulate(field: FormlyFieldConfig) {
    if (field.type !== 'range' || 'defaultValue' in field) return;
    const min = field.props?.min ?? 0;
    field.defaultValue = isFinite(+min) ? +min : 0;
  }
}

/**
 * Clear the sibling fields listed in props.resets when the user changes this field,
 * such as a model name that only makes sense for the previous provider.
 */
export class ResetsExtension implements FormlyExtension {
  prePopulate(field: FormlyFieldConfig) {
    const resets: string[] | undefined = field.props?.resets;
    if (!resets?.length || (field.props as any).resetsChange) return;
    const change = field.props!.change;
    (field.props as any).resetsChange = true;
    field.props!.change = (f: FormlyFieldConfig, event?: any) => {
      change?.(f, event);
      for (const key of resets) {
        if (f.model) delete f.model[key];
        f.form?.get(key)?.setValue(undefined);
      }
    };
  }
}

const formlyFieldExpressionConfig = withFormlyFieldExpression();

export function provideJasperFormly() {
  const config: ConfigOption = {
    extensions: [
      ...(formlyFieldExpressionConfig.extensions || []),
      { name: 'id-prefix', extension: new IdPrefixExtension() },
      { name: 'range-default', extension: new RangeDefaultExtension() },
      { name: 'resets', extension: new ResetsExtension() },
    ],
    validationMessages: [
      { name: 'required', message: $localize`This field is required` },
      { name: 'step', message: (error: { step: number, base: number }) => error.base
          ? $localize`Must be ${error.base} plus a multiple of ${error.step}`
          : $localize`Must be a multiple of ${error.step}` },
    ],
    wrappers: [{
      name: 'form-field',
      component: FormlyWrapperFormField,
    }, {
      name: 'form-group',
      component: FormlyWrapperFormGroup,
    }],
    types: [{
      name: 'list',
      component: ListTypeComponent,
    }, {
      name: 'input',
      component: FormlyFieldInput,
      wrappers: ['form-field'],
    }, {
      name: 'range',
      component: FormlyFieldRange,
      wrappers: ['form-field'],
      defaultOptions: {
        props: {
          min: 0,
          max: 10,
          step: 1,
        }
      }
    }, {
      name: 'string',
      extends: 'input',
    }, {
      name: 'number',
      extends: 'input',
      defaultOptions: {
        props: {
          type: 'number',
        },
      },
    }, {
      name: 'integer',
      extends: 'input',
      defaultOptions: {
        props: {
          type: 'number',
          step: 1,
        },
      },
    }, {
      name: 'color',
      extends: 'input',
      defaultOptions: {
        props: {
          type: 'color',
          label: $localize`Color: `,
          clear: true,
        },
      },
    }, {
      name: 'url',
      extends: 'input',
      defaultOptions: {
        props: {
          type: 'url',
          label: $localize`URL:`,
        },
        validators: {
          pattern: {
            expression: (c: AbstractControl) => !c.value || URI_REGEX.test(c.value),
            message: $localize`Must be a valid URI (see RFC 3986).`,
          }
        },
      },
    }, {
      name: 'urls',
      extends: 'list',
      defaultOptions: {
        props: {
          showLabel: true,
          label: $localize`URLs: `,
          showAdd: true,
          addText: $localize`+ Add another URL`,
        },
        fieldArray: {
          type: 'url',
          props: {
            label: $localize`🔗️`,
          }
        },
      },
    }, {
      name: 'ref',
      component: FormlyFieldRefInput,
      wrappers: ['form-field'],
      defaultOptions: {
        props: {
          label: $localize`URL:`,
        },
        validators: {
          pattern: {
            expression: (c: AbstractControl) => !c.value || URI_REGEX.test(c.value),
            message: $localize`Must be a valid URI (see RFC 3986).`,
          }
        },
      },
    }, {
      name: 'refs',
      extends: 'list',
      defaultOptions: {
        props: {
          showLabel: true,
          label: $localize`URLs: `,
          showAdd: true,
          addText: $localize`+ Add another URL`,
        },
        fieldArray: {
          type: 'ref',
          props: {
            label: $localize`🔗️`,
          }
        },
      },
    }, {
      name: 'email',
      extends: 'input',
      defaultOptions: {
        props: {
          type: 'email',
          label: $localize`Email:`,
        },
      },
    }, {
      name: 'tel',
      extends: 'input',
      defaultOptions: {
        props: {
          type: 'tel',
          label: $localize`Telephone:`,
        },
      },
    }, {
      name: 'date',
      extends: 'input',
      defaultOptions: {
        props: {
          type: 'date',
          label: $localize`Date:`,
        },
      },
    }, {
      name: 'time',
      extends: 'input',
      defaultOptions: {
        props: {
          type: 'time',
          label: $localize`Time:`,
        },
      },
    }, {
      name: 'datetime',
      extends: 'input',
      defaultOptions: {
        props: {
          type: 'datetime-local',
        },
      },
    }, {
      name: 'week',
      extends: 'input',
      defaultOptions: {
        props: {
          type: 'week',
          label: $localize`Week:`,
        },
      },
    }, {
      name: 'month',
      extends: 'input',
      defaultOptions: {
        props: {
          type: 'month',
          label: $localize`Month:`,
        },
      },
    }, {
      name: 'duration',
      component: FormlyFieldDuration,
      wrappers: ['form-field'],
      defaultOptions: {
        props: {
          label: $localize`Duration:`,
          datalist: [
            { value: 'PT1M', label: $localize`1 min` },
            { value: 'PT5M', label: $localize`5 mins` },
            { value: 'PT15M', label: $localize`15 mins` },
            { value: 'PT30M', label: $localize`30 mins` },
            { value: 'PT1H', label: $localize`1 hour` },
            { value: 'PT2H', label: $localize`2 hours` },
            { value: 'PT6H', label: $localize`6 hours` },
            { value: 'PT12H', label: $localize`12 hours` },
            { value: 'PT24H', label: $localize`1 day` },
          ],
        },
      },
    }, {
      name: 'image',
      extends: 'ref',
      defaultOptions: {
        props: {
          label: $localize`Image:`,
        },
      },
    }, {
      name: 'video',
      extends: 'ref',
      defaultOptions: {
        props: {
          label: $localize`Video:`,
        },
      },
    }, {
      name: 'audio',
      extends: 'ref',
      defaultOptions: {
        props: {
          label: $localize`Audio:`,
        },
      },
    }, {
      name: 'pdf',
      extends: 'ref',
    }, {
      name: 'qr',
      extends: 'ref',
    }, {
      name: 'tag',
      component: FormlyFieldTagInput,
      wrappers: ['form-field'],
      defaultOptions: {
        props: {
          type: 'email',
          label: $localize`Tag:`,
        },
        validators: {
          pattern: {
            expression: (c: AbstractControl) => !c.value || TAG_REGEX.test(c.value),
            message: $localize`Tags must be lower case letters, numbers, periods and forward slashes.
Must not start with a forward slash or period.
Must not or contain two forward slashes or periods in a row.
Protected tags start with a plus sign.
Private tags start with an underscore.
(i.e. "science", "my/tag", or "_my/private/tag")`,
          }
        },
      },
    }, {
      name: 'stencil',
      component: FormlyFieldStencil,
      wrappers: ['form-field'],
      defaultOptions: {
        validators: {
          stencil: {
            expression: (c: AbstractControl, field: FormlyFieldConfig) => {
              if (!c.value) return true;
              // A hierarchical field has the tag filled out up to each line
              const tag = Array.isArray(c.value) ? c.value[c.value.length - 1] : c.value;
              return matchesInputTag(parseInputTag(field.props?.template || ''), tag);
            },
            message: $localize`Fill out every part of the tag.`,
          },
        },
      },
    }, {
      name: 'origin',
      extends: 'input',
      defaultOptions: {
        props: {
          type: 'email',
          label: $localize`@`,
        },
        validators: {
          pattern: {
            expression: (c: AbstractControl) => !c.value || ORIGIN_REGEX.test(c.value),
            message: $localize`Origins must start with an at sign (@) and contain only lowercase letters, numbers, and periods.
The default origin is blank.
Must not start with a period or contain two periods in a row.
(i.e. "@origin", "@my.origin", or "").`,
          }
        },
      },
    }, {
      name: 'originSelector',
      extends: 'input',
      defaultOptions: {
        props: {
          type: 'email',
          label: $localize`@`,
        },
        validators: {
          pattern: {
            expression: (c: AbstractControl) => !c.value || ORIGIN_WILDCARD_REGEX.test(c.value),
            message: $localize`Origins must start with an at sign (@) and contain only lowercase letters, numbers, and periods.
May end with a wildcard (i.e. "@*" or "@my.*").
The default origin is blank.
Must not start with a period or contain two periods in a row.
(i.e. "@origin", "@my.origin", "@my.*", or "").`,
          }
        },
      },
    }, {
      name: 'originSelectorList',
      extends: 'list',
      defaultOptions: {
        props: {
          label: $localize`Origins: `,
          addText: $localize`+ Add another origin`,
          keepBlank: true,
        },
        fieldArray: {
          type: 'originSelector',
        },
      },
    }, {
      name: 'plugin',
      extends: 'tag',
      defaultOptions: {
        props: {
          type: 'email',
          label: $localize`Plugin:`,
        },
        validators: {
          pattern: {
            expression: (c: AbstractControl) => !c.value || PLUGIN_REGEX.test(c.value),
            message: $localize`Plugin tags must start with the "plugin/", "+plugin/" or "_plugin/" prefix.
Tags must be lower case letters, numbers, periods and forward slashes.
Must not start with a forward slash or period.
Must not or contain two forward slashes or periods in a row.
Protected tags start with a plus sign.
Private tags start with an underscore.
(i.e. "plugin/thumbnail", "plugin/image" "+plugin/cron", or "_plugin/admin")`,
          }
        },
      },
    }, {
      name: 'template',
      extends: 'tag',
      defaultOptions: {
        props: {
          type: 'email',
          label: $localize`Template:`,
          required: false,
        },
        validators: {
          pattern: {
            expression: (c: AbstractControl) => !c.value || TAG_REGEX.test(c.value),
            message: $localize`Templates must be lower case letters, numbers, periods and forward slashes.
The root template is blank.
Must not start with a forward slash or period.
Must not or contain two forward slashes or periods in a row.
Protected tags start with a plus sign.
Private tags start with an underscore.
(i.e. "", "science", "my/tag", or "_my/private/tag")`,
          }
        },
      },
    }, {
      name: 'tags',
      extends: 'list',
      defaultOptions: {
        props: {
          label: $localize`Tags: `,
          addText: $localize`+ Add another tag`,
        },
        fieldArray: {
          type: 'tag',
          props: {
            label: $localize`🏷️`,
          }
        },
      },
    }, {
      name: 'qtag',
      extends: 'tag',
      defaultOptions: {
        validators: {
          pattern: {
            expression: (c: AbstractControl) => !c.value || QUALIFIED_TAG_REGEX.test(c.value),
            message: $localize`Tags must be lower case letters, numbers, periods and forward slashes.
Must not start with a forward slash or period.
Must not or contain two forward slashes or periods in a row.
Tags may be qualified with an origin.
Origins must start with an at sign (@) and contain only lowercase letters, numbers, and periods.
Protected tags start with a plus sign.
Private tags start with an underscore.
(i.e. "science", "science@origin" "my/tag", or "_my/private/tag")`,
          }
        },
      },
    }, {
      name: 'qtags',
      extends: 'tags',
      defaultOptions: {
        fieldArray: {
          type: 'qtag',
        },
      },
    }, {
      name: 'user',
      extends: 'tag',
      defaultOptions: {
        props: {
          label: $localize`User: `,
        },
        validators: {
          pattern: {
            expression: (c: AbstractControl) => !c.value || USER_REGEX.test(c.value),
            message: $localize`User tags must start with the "+user/" or "_user/" prefix.
Tags must be lower case letters and forward slashes. Must not start with a slash or contain two forward slashes in a row. Private
tags start with an underscore.
(i.e. "+user/alice", "_user/bob", or "+user/department/charlie")`,
          }
        },
      },
    }, {
      name: 'users',
      extends: 'list',
      defaultOptions: {
        props: {
          label: $localize`Users: `,
          addText: $localize`+ Add another user`,
        },
        fieldArray: {
          type: 'user',
          props: {
            label: $localize`🏷️`,
          }
        },
      },
    }, {
      name: 'userMap',
      component: FormlyFieldUserMap,
      defaultOptions: {
        props: {
          label: $localize`Users: `,
          addText: $localize`+ Add another user`,
        },
        fieldArray: {
          fieldGroup: [{
            key: 'local',
            type: 'user',
            wrappers: [],
          }, {
            key: 'remote',
            type: 'user',
            wrappers: [],
          }],
        },
      },
    }, {
      name: 'map',
      component: FormlyFieldMap,
      wrappers: ['form-field'],
      defaultOptions: {
        props: {
          addText: $localize`+ Add another entry`,
        },
        validators: {
          integers: {
            expression: (c: AbstractControl) => Object.values(c.value || {}).every(v => Number.isInteger(v)),
            message: $localize`Values must be whole numbers.`,
          },
        },
      },
    }, {
      name: 'tagOriginSelectorMap',
      extends: 'map',
      defaultOptions: {
        props: {
          keyPlaceholder: $localize`Tag or origin selector`,
        },
        validators: {
          selectors: {
            expression: (c: AbstractControl) => Object.keys(c.value || {}).every(k => TAG_ORIGIN_SELECTOR_REGEX.test(k)),
            message: $localize`Keys must be tags or origins, such as "@origin", "+plugin/delta@origin" or "_plugin/delta".`,
          },
        },
      },
    }, {
      name: 'quser',
      extends: 'user',
      defaultOptions: {
        props: {
          label: $localize`User: `,
        },
        validators: {
          pattern: {
            expression: (c: AbstractControl) => !c.value || QUALIFIED_USER_REGEX.test(c.value),
            message: $localize`User tags must start with the "+user/" or "_user/" prefix.
Tags must be lower case letters and forward slashes. Must not start with a slash or contain two forward slashes in a row. Private
tags start with an underscore.
Tags may be qualified with an origin.
Origins must start with an at sign (@) and contain only lowercase letters, numbers, and periods.
(i.e. "+user/alice", "_user/bob", or "+user/department/charlie")`,
          }
        },
      },
    }, {
      name: 'qusers',
      extends: 'users',
      defaultOptions: {
        fieldArray: {
          type: 'quser',
        },
      },
    }, {
      name: 'selector',
      extends: 'tag',
      defaultOptions: {
        props: {
          label: $localize`Tag: `,
        },
        validators: {
          pattern: {
            expression: (c: AbstractControl) => !c.value || SELECTOR_REGEX.test(c.value),
            message: $localize`Tags must be lower case letters, numbers, periods and forward slashes.
Must not start with a forward slash or period.
Must not or contain two forward slashes or periods in a row.
Use the local wildcard (*) to match all tags with a local origin.
Tags may be qualified with an origin, or a wildcard origin (@*).
Origins must start with an at sign (@) and contain only lowercase letters, numbers, and periods.
Use an origin without a tag to match all tags at that origin.
The wildcard origin (@*) by itself will match everything.
Protected tags start with a plus sign.
Private tags start with an underscore.
(i.e. "*", "science", "science@origin" "my/tag@", or "_my/private/tag")`,
          }
        },
      },
    }, {
      name: 'selectors',
      extends: 'tags',
      defaultOptions: {
        fieldArray: {
          type: 'selector',
          props: {
            label: $localize`🔖️`,
          }
        },
      },
    }, {
      name: 'tagOriginSelector',
      extends: 'tag',
      defaultOptions: {
        props: {
          label: $localize`Tag: `,
        },
        validators: {
          pattern: {
            expression: (c: AbstractControl) => !c.value || TAG_ORIGIN_SELECTOR_REGEX.test(c.value),
            message: $localize`Tags must be lower case letters, numbers, periods and forward slashes.
Must not start with a forward slash or period.
Must not or contain two forward slashes or periods in a row.
Tags may be qualified with an origin.
Origins must start with an at sign (@) and contain only lowercase letters, numbers, and periods.
Use an origin without a tag to match all tags at that origin.
Missing origins match the default origin.
Use @* to match any top-level origin, or @origin.* to match direct sub-origins of @origin.
Negation (!) is not allowed.
Protected tags start with a plus sign.
Private tags start with an underscore.
(i.e. "", "science", "science@origin", "@origin", "@origin.*", "@*", or "_my/private/tag")`,
          }
        },
      },
    }, {
      name: 'tagOriginSelectors',
      extends: 'tags',
      defaultOptions: {
        props: {
          keepBlank: true,
        },
        fieldArray: {
          type: 'tagOriginSelector',
          props: {
            label: $localize`🔖️`,
          }
        },
      },
    }, {
      name: 'query',
      component: FormlyFieldQueryInput,
      wrappers: ['form-field'],
      defaultOptions: {
        props: {
          label: $localize`Query: `,
        },
        validators: {
          pattern: {
            expression: (c: AbstractControl) => !c.value || QUERY_REGEX.test(c.value),
            message: $localize`Queries support AND (:), OR (|), NOT (!) and grouping qualified tags (parentheses).
Tags must be lower case letters, numbers, periods and forward slashes.
Must not start with a forward slash or period.
Must not or contain two forward slashes or periods in a row.
Use the local wildcard (*) to match all tags with a local origin.
Tags may be qualified with an origin, or a wildcard origin (@*).
Origins must start with an at sign (@) and contain only lowercase letters, numbers, and periods.
Use an origin without a tag to match all tags at that origin.
The wildcard origin (@*) by itself will match everything.
Protected tags start with a plus sign.
Private tags start with an underscore.
(i.e. "science:news", "science@origin science@other" "your/tag my/tag", "!cool", or "news:_my/private/tag")`,
          }
        },
      },
    }, {
      name: 'bookmark',
      component: FormlyFieldBookmarkInput,
      wrappers: ['form-field'],
      defaultOptions: {
        props: {
          label: $localize`Bookmark: `,
        },
        validators: {
          pattern: {
            expression: (c: AbstractControl) => {
              if (!c.value) return true;
              const query = c.value.split('?')[0];
              return !query || QUERY_REGEX.test(query);
            },
            message: $localize`Queries support AND (:), OR (|), NOT (!) and grouping qualified tags (parentheses).
Tags must be lower case letters, numbers, periods and forward slashes.
Must not start with a forward slash or period.
Must not or contain two forward slashes or periods in a row.
Use the local wildcard (*) to match all tags with a local origin.
Tags may be qualified with an origin, or a wildcard origin (@*).
Origins must start with an at sign (@) and contain only lowercase letters, numbers, and periods.
Use an origin without a tag to match all tags at that origin.
The wildcard origin (@*) by itself will match everything.
Protected tags start with a plus sign.
Private tags start with an underscore.
(i.e. "science:news", "science@origin science@other" "your/tag my/tag", "!cool", or "news:_my/private/tag")`,
          }
        },
      },
    }, {
      name: 'queries',
      extends: 'selectors',
      defaultOptions: {
        props: {
          label: $localize`Query: `,
          addText: $localize`+ Add another query`,
        },
        fieldArray: {
          type: 'query',
        },
      },
    }, {
      name: 'bookmarks',
      extends: 'selectors',
      defaultOptions: {
        props: {
          label: $localize`Bookmarks: `,
          addText: $localize`+ Add another bookmark`,
        },
        fieldArray: {
          type: 'bookmark',
        },
      },
    }, {
      name: 'editor',
      component: FormlyFieldEditor,
      wrappers: ['form-field'],
    }, {
      name: 'textarea',
      component: FormlyFieldTextArea,
      wrappers: ['form-field'],
    }, {
      name: 'code',
      component: FormlyFieldCode,
      wrappers: ['form-field'],
    }, {
      name: 'checkbox',
      component: FormlyFieldCheckbox,
      wrappers: ['form-field'],
    }, {
      name: 'multicheckbox',
      component: FormlyFieldMultiCheckbox,
      wrappers: ['form-field'],
    }, {
      name: 'boolean',
      extends: 'checkbox',
    }, {
      name: 'radio',
      component: FormlyFieldRadio,
      wrappers: ['form-field'],
    }, {
      name: 'select',
      component: FormlyFieldSelect,
      wrappers: ['form-field'],
    }, {
      name: 'enum',
      extends: 'select',
    }, {
      name: 'location',
      component: FormlyFieldLocation,
      wrappers: ['form-field'],
      defaultOptions: {
        props: {
          label: $localize`Location: `,
        },
        validators: {
          location: {
            // A blank point in a list of points would not be a valid position
            expression: (c: AbstractControl, field: FormlyFieldConfig) => isPosition(c.value) || !c.value && !field.parent?.fieldArray,
            message: $localize`Pick a location.`,
          },
        },
      },
    }, {
      name: 'child-plugin',
      component: FormlyFieldChildPlugin,
    }, {
      name: 'geometries',
      component: FormlyFieldGeometries,
      defaultOptions: {
        props: {
          label: $localize`Features:`,
          addText: $localize`+ Add Feature`,
          parent: 'plugin/geo',
        },
      },
    }, {
      name: 'geo-style',
      component: FormlyFieldGeoStyle,
    }, {
      name: 'bbox',
      component: FormlyFieldBbox,
      wrappers: ['form-field'],
      defaultOptions: {
        props: {
          label: $localize`Bounds: `,
        },
      },
    }, {
      name: 'sorts',
      component: FormlyFieldSorts,
      wrappers: ['form-field'],
      defaultOptions: {
        props: {
          label: $localize`Sorts:`,
        },
      },
    }, {
      name: 'filters',
      component: FormlyFieldFilters,
      wrappers: ['form-field'],
      defaultOptions: {
        props: {
          label: $localize`Filters:`,
        },
      },
    }, {
      name: 'configs',
      component: FormlyFieldConfigs,
      wrappers: ['form-field'],
      defaultOptions: {
        validators: {
          configs: {
            expression: (c: AbstractControl, field: FormlyFieldConfig) => validConfigs(field.props?.configs, c.value),
            message: $localize`Required value missing`,
          },
        },
      },
    }, {
      name: 'sort-configs',
      extends: 'configs',
      defaultOptions: {
        props: {
          configs: 'sorts',
          label: $localize`Sorts:`,
        },
      },
    }, {
      name: 'filter-configs',
      extends: 'configs',
      defaultOptions: {
        props: {
          configs: 'filters',
          label: $localize`Filters:`,
        },
      },
    }, {
      name: 'action-configs',
      extends: 'configs',
      defaultOptions: {
        props: {
          configs: 'actions',
          label: $localize`Actions:`,
        },
      },
    }, {
      name: 'theme',
      component: FormlyFieldTheme,
      wrappers: ['form-field'],
      defaultOptions: {
        props: {
          label: $localize`Theme:`,
        },
      },
    }, {
      name: 'themes',
      component: FormlyFieldThemes,
      wrappers: ['form-field'],
    }, {
      name: 'modmail',
      extends: 'checkbox',
      component: FormlyFieldModmail,
    }],
  };
  return provideFormlyCore([config, {
    types: [formlyType(config.types!)],
  }]);
}
