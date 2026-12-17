const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
} = require('discord.js');
const store = require('../lib/store');
const { embed, okEmbed, errEmbed, EPHEMERAL } = require('../lib/helpers');
const { reply, defer, send } = require('../lib/respond');
const { logEvent } = require('../lib/logs');

function registerEmbed(text) {
  return embed(
    '🪪 Registrierung',
    text || 'Klicke auf **Registrieren**, um deinen Namen festzulegen.\nDu bekommst danach automatisch Zugriff auf den Server.',
  );
}

function registerRow() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('register:start').setLabel('Registrieren').setEmoji('🪪').setStyle(ButtonStyle.Primary),
  );
}

const registerCmd = {
  data: new SlashCommandBuilder()
    .setName('register')
    .setDescription('Club-/Mitglieder-Registrierung mit Namensabfrage')
    .addSubcommand((s) =>
      s
        .setName('setup')
        .setDescription('Sendet ein Registrierungs-Panel')
        .addChannelOption((o) => o.setName('kanal').setDescription('Kanal für das Panel').setRequired(true).addChannelTypes(ChannelType.GuildText))
        .addRoleOption((o) => o.setName('rolle').setDescription('Rolle, die nach der Registrierung vergeben wird').setRequired(true))
        .addStringOption((o) => o.setName('text').setDescription('Beschreibung des Panels').setMaxLength(2000)),
    )
    .addSubcommand((s) => s.setName('disable').setDescription('Schaltet die Registrierung aus')),
  execute: async (interaction) => {
    const guild = interaction.guild;
    const g = store.getGuild(guild.id);
    if (!interaction.memberPermissions.has(PermissionFlagsBits.ManageGuild)) {
      return reply(interaction, { embeds: [errEmbed('Du benötigst die Berechtigung „Server verwalten“.')], ...EPHEMERAL() });
    }
    if (interaction.options.getSubcommand() === 'disable') {
      g.register = { channelId: null, roleId: null, text: null };
      store.save();
      return reply(interaction, { embeds: [okEmbed('Registrierung wurde deaktiviert.')], ...EPHEMERAL() });
    }
    const channel = interaction.options.getChannel('kanal');
    const role = interaction.options.getRole('rolle');
    const text = interaction.options.getString('text') || null;
    if (role.id === guild.id || role.managed) {
      return reply(interaction, { embeds: [errEmbed('Diese Rolle kann nicht vergeben werden.')], ...EPHEMERAL() });
    }
    if (role.position >= guild.members.me.roles.highest.position) {
      return reply(interaction, { embeds: [errEmbed('Die Rolle liegt über meiner höchsten Rolle.')], ...EPHEMERAL() });
    }
    g.register = { channelId: channel.id, roleId: role.id, text };
    store.save();
    await defer(interaction);
    try {
      const msg = await send(channel, { embeds: [registerEmbed(text)], components: [registerRow()] });
      return reply(interaction, { embeds: [okEmbed(`Registrierungs-Panel wurde in ${channel} gesendet. [Zum Panel](${msg.url})`)], ...EPHEMERAL() });
    } catch (err) {
      return reply(interaction, { embeds: [errEmbed(`Panel konnte nicht gesendet werden: ${err.message}`)], ...EPHEMERAL() });
    }
  },
};

module.exports = {
  commands: [registerCmd],
  panel: { embed: registerEmbed, row: registerRow },
  components: [
    {
      customId: 'register:start',
      handle: async (interaction) => {
        const modal = new ModalBuilder().setCustomId('register:modal').setTitle('Registrierung');
        const input = new TextInputBuilder()
          .setCustomId('name')
          .setLabel('Dein Name (wird als Spitzname gesetzt)')
          .setStyle(TextInputStyle.Short)
          .setRequired(true)
          .setMinLength(2)
          .setMaxLength(32);
        modal.addComponents(new ActionRowBuilder().addComponents(input));
        await interaction.showModal(modal);
      },
    },
  ],
  modals: [
    {
      customId: 'register:modal',
      handle: async (interaction) => {
        const guild = interaction.guild;
        const g = store.getGuild(guild.id);
        if (!g.register.roleId) {
          return reply(interaction, { embeds: [errEmbed('Die Registrierung ist aktuell nicht eingerichtet.')], ...EPHEMERAL() });
        }
        const name = interaction.fields.getTextInputValue('name').trim();
        if (name.length < 2) {
          return reply(interaction, { embeds: [errEmbed('Der Name ist zu kurz (mindestens 2 Zeichen).')], ...EPHEMERAL() });
        }
        const role = guild.roles.cache.get(g.register.roleId);
        if (!role) {
          return reply(interaction, { embeds: [errEmbed('Die Registrierungs-Rolle existiert nicht mehr.')], ...EPHEMERAL() });
        }
        const me = guild.members.me;
        const member = interaction.member;
        let nickOk = true;
        let roleOk = true;
        try {
          if (role.position < me.roles.highest.position) {
            await member.roles.add(role, 'Registrierung');
          } else {
            roleOk = false;
          }
        } catch {
          roleOk = false;
        }
        try {
          await member.setNickname(name.slice(0, 32), 'Registrierung');
        } catch {
          nickOk = false;
        }
        if (!roleOk) {
          return reply(interaction, { embeds: [errEmbed('Rolle konnte nicht vergeben werden (Rollen-Hierarchie prüfen).')], ...EPHEMERAL() });
        }
        await logEvent(guild, embed('🪪 Neues Mitglied registriert', `**Mitglied:** <@${member.id}> (${member.user.tag})\n**Name:** ${name}`));
        return reply(interaction, {
          embeds: [
            okEmbed(
              `Vielen Dank, **${name}**! Du bist jetzt registriert.${nickOk ? '' : '\n*(Dein Spitzname konnte nicht gesetzt werden – vermutlich fehlt mir die Berechtigung oder deine höchste Rolle liegt höher.)*'}`,
              '🪪 Registrierung erfolgreich',
            ),
          ],
          ...EPHEMERAL(),
        });
      },
    },
  ],
};
